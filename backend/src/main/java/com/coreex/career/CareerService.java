package com.coreex.career;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;

import com.coreex.ai.AiService;
import com.coreex.applications.ApplicationService;
import com.coreex.applications.MatchScores;
import com.coreex.career.CareerResults.Answer;
import com.coreex.career.CareerResults.Attachment;
import com.coreex.career.CareerResults.Email;
import com.coreex.career.CareerResults.Evidence;
import com.coreex.career.CareerResults.Fit;
import com.coreex.career.CareerResults.Gathered;
import com.coreex.career.CareerResults.Practice;
import com.coreex.career.CareerResults.Prep;
import com.coreex.career.CareerResults.Reply;
import com.coreex.career.CareerResults.Stored;
import com.coreex.career.CareerResults.Subject;
import com.coreex.career.CareerResults.Summary;
import com.coreex.common.ApiException;

import tools.jackson.databind.json.JsonMapper;

/**
 * Runs Career AI tasks for an Application (ADR 0013) and keeps their results. Every query carries the owner id. The
 * posting and every document go to the model as tagged data; a result cites only ids that were in the prompt; and a
 * result is stored only if its inputs are unchanged since the call began. "Out of date" is a fingerprint compare.
 */
@Service
public class CareerService implements MatchScores {

	/** The most characters of a Fit check an agent may save; 15 requirements cut to their limits fit well inside it. */
	private static final int FIT_MAX = 60_000;

	private final JdbcClient jdbc;

	private final AiService ai;

	private final ApplicationService applications;

	private final CareerEvidence inputs;

	private final TransactionTemplate tx;

	private final Clock clock;

	private final JsonMapper json = JsonMapper.builder().build();

	CareerService(JdbcClient jdbc, AiService ai, ApplicationService applications, CareerEvidence inputs, TransactionTemplate tx, Clock clock) {
		this.inputs = inputs;
		this.clock = clock;
		this.jdbc = jdbc;
		this.ai = ai;
		this.applications = applications;
		this.tx = tx;
	}

	/** The "Sends: ..." line of every task, by kind. */
	public Map<String, String> sends() {
		return Map.of(CareerTask.FIT.kind(), CareerTask.FIT.sends(), CareerTask.DRAFT.kind(), CareerTask.DRAFT.sends(),
				CareerTask.TIGHTEN.kind(), CareerTask.TIGHTEN.sends(), CareerTask.PREP.kind(), CareerTask.PREP.sends(),
				CareerTask.PRACTICE.kind(), CareerTask.PRACTICE.sends(), CareerTask.DEBRIEF.kind(), CareerTask.DEBRIEF.sends(),
				CareerTask.EMAIL.kind(), CareerTask.EMAIL.sends(), CareerTask.FOLLOW_UP.kind(), CareerTask.FOLLOW_UP.sends(),
				CareerTask.THANK_YOU.kind(), CareerTask.THANK_YOU.sends(),
				CareerTask.REPLY.kind(), CareerTask.REPLY.sends());
	}

	/** Runs the Fit check and stores its result. */
	public Stored fit(UUID owner, UUID applicationId) {
		return run(owner, applicationId, CareerTask.FIT, Subject.NONE, (answer, given) -> CareerParsing.parseFit(answer, given, "COREEX"),
				"Your posting or Knowledge changed while the AI was working. Run the check again.");
	}

	/**
	 * Stores a Fit check the User's own agent made, with no model call and no budget. It is held to the same rules as one CoreEx made:
	 * the same shape and limits, only evidence the Fit check could see, and a score worked out here.
	 */
	public Stored saveFit(UUID owner, UUID applicationId, String answer) {
		if (answer != null && answer.length() > FIT_MAX) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "The Fit check is too long to save.");
		}
		requirePosting(owner, applicationId, CareerTask.FIT);
		// shortcut: every save adds a result and the agent's wording of a gate question is not checked, only the prompt tells the model never to say the person lacks something; keep only the newest and screen the words when abuse shows up.
		var before = inputs.gather(owner, applicationId, CareerTask.FIT, Subject.NONE);
		var fit = CareerParsing.parseFit(answer == null ? "" : answer, before.ids(), "AGENT");
		return store(owner, applicationId, CareerTask.FIT, Subject.NONE, before, fit, 0, 0,
				"Your posting or Knowledge changed while the Fit check was saved. Save it again.");
	}

	/** Drafts an answer to a form question from the posting and the User's evidence; kept as a result until accepted or rejected. */
	public Stored draft(UUID owner, UUID applicationId, UUID questionId) {
		inputs.question(owner, applicationId, questionId);
		return run(owner, applicationId, CareerTask.DRAFT, Subject.question(questionId), (answer, given) -> CareerParsing.parseDraft(questionId, answer, given),
				"Your posting, Knowledge or question changed while the AI was working. Draft again.");
	}

	/** Shortens the current answer without going over the limit; a result that is not shorter or not within the limit is refused. */
	public Stored tighten(UUID owner, UUID applicationId, UUID questionId) {
		var question = inputs.question(owner, applicationId, questionId);
		if (question.answer().isBlank()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Write an answer first, then tighten it.");
		}
		return run(owner, applicationId, CareerTask.TIGHTEN, Subject.question(questionId), (answer, given) -> CareerParsing.parseTighten(question, answer),
				"Your answer changed while the AI was working. Tighten again.");
	}

	private void requirePosting(UUID owner, UUID applicationId, CareerTask task) {
		if (task.inputs().contains(CareerTask.Input.POSTING)) {
			var posting = applications.get(owner, applicationId).postingText();
			if (posting == null || posting.isBlank()) {
				throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Add the posting text to this Application first.");
			}
		}
	}

	private Stored run(UUID owner, UUID applicationId, CareerTask task, Subject subject,
			java.util.function.BiFunction<String, Set<UUID>, Object> parse, String changed) {
		requirePosting(owner, applicationId, task);
		var before = inputs.gather(owner, applicationId, task, subject);
		var reply = ai.askWithUse(owner, task.system(), before.data(), task.schema());
		var result = parse.apply(reply.text(), before.ids());
		return store(owner, applicationId, task, subject, before, result, reply.inputTokens(), reply.outputTokens(), changed);
	}

	/** Keeps a result, unless the inputs it was made from changed since {@code before} was gathered. */
	private Stored store(UUID owner, UUID applicationId, CareerTask task, Subject subject, Gathered before, Object result,
			long inputTokens, long outputTokens, String changed) {
		Set<UUID> evidence = switch (result) {
			case Fit fit -> fit.requirements().stream().flatMap(r -> r.evidence().stream()).collect(Collectors.toCollection(LinkedHashSet::new));
			case Answer answer -> new LinkedHashSet<>(answer.evidence());
			case Email email -> new LinkedHashSet<>(email.evidence());
				case Reply replied -> new LinkedHashSet<>(replied.evidence());
			case Prep prep -> prep.stress().stream().flatMap(p -> p.evidence().stream()).collect(Collectors.toCollection(LinkedHashSet::new));
			default -> Set.of();
		};
		return tx.execute(status -> {
			// The inputs and the Application are read again here: a result for inputs that changed during the call is refused.
			var now = inputs.gather(owner, applicationId, task, subject);
			if (!now.fingerprint().equals(before.fingerprint())) {
				throw new ApiException(HttpStatus.CONFLICT, "CONFLICT", changed);
			}
			return jdbc.sql("""
					insert into career_results (owner_id, item_id, kind, data, evidence_ids, input_fingerprint, input_tokens, output_tokens)
					select :owner, i.id, :kind, :data::jsonb, :evidence, :fingerprint, :in, :out from items i
					where i.id = :app and i.owner_id = :owner and i.deleted_at is null returning id, created_at""")
					.param("owner", owner).param("app", applicationId).param("kind", task.kind())
					.param("data", json.writeValueAsString(result)).param("evidence", evidence.toArray(UUID[]::new))
					.param("fingerprint", now.fingerprint()).param("in", inputTokens).param("out", outputTokens)
					.query((rs, n) -> new Stored(rs.getObject("id", UUID.class), task.kind(), result, null, false,
							rs.getObject("created_at", OffsetDateTime.class).toInstant()))
					.optional().orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Application not found."));
		});
	}

	/** Interview prep for one interview that has not started yet. */
	public Stored prep(UUID owner, UUID applicationId, int interviewSeq) {
		var interview = CareerEvidence.interview(applications.get(owner, applicationId), interviewSeq);
		if (!interview.at().isAfter(Instant.now())) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "That interview has already started. Prepare for an upcoming one.");
		}
		return run(owner, applicationId, CareerTask.PREP, Subject.interview(interviewSeq), (answer, given) -> CareerParsing.parsePrep(interviewSeq, answer, given),
				"Your posting, Knowledge or interview changed while the AI was working. Prepare again.");
	}

	/** Feedback on one typed practice answer; the attempt is kept as a result and is never out of date. */
	public Stored practice(UUID owner, UUID applicationId, String question, String answer) {
		var q = question == null ? "" : question.strip();
		var a = answer == null ? "" : answer.strip();
		if (q.isEmpty() || q.length() > 500 || a.isEmpty() || a.length() > 5_000) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Give a question up to 500 characters and an answer up to 5,000.");
		}
		return run(owner, applicationId, CareerTask.PRACTICE, new Subject(null, null, q, a, null), (reply, given) -> CareerParsing.parsePractice(q, a, reply),
				"Your Application changed while the AI was working. Try again.");
	}

	/** The AI summary of what to improve from one Debrief. */
	public Stored debriefSummary(UUID owner, UUID applicationId, int interviewSeq) {
		return run(owner, applicationId, CareerTask.DEBRIEF, Subject.interview(interviewSeq), (answer, given) -> CareerParsing.parseSummary(interviewSeq, answer),
				"Your Debrief changed while the AI was working. Summarise again.");
	}

	/**
	 * Reads an employer's email the User pasted into the Application: what it asks, what it leaves unconfirmed, a reply draft and
	 * the changes it proposes. The quoted history is stripped first, the email is data, and nothing in the Application changes.
	 */
	public Stored reply(UUID owner, UUID applicationId, String raw) {
		var message = QuotedEmail.strip(raw);
		if (message.isEmpty()) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Paste the employer's email first.");
		}
		var application = applications.get(owner, applicationId);
		var today = LocalDate.now(clock.withZone(ZoneOffset.UTC));
		return run(owner, applicationId, CareerTask.REPLY, Subject.message(message),
				(answer, given) -> CareerParsing.parseReply(message, answer, given, application.stage(), today),
				"Your Application, Offer, Knowledge or Stories changed while the AI was working. Read the email again.");
	}

	/** The reply result with this id, when it is a reply of this User's Application; 404 otherwise. */
	public Reply replyOf(UUID owner, UUID applicationId, UUID resultId) {
		applications.get(owner, applicationId);
		var data = jdbc.sql("""
				select data::text from career_results
				where id = :id and owner_id = :owner and item_id = :app and kind = 'REPLY'""")
				.param("id", resultId).param("owner", owner).param("app", applicationId).query(String.class).optional()
				.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Result not found."));
		return json.readValue(data, Reply.class);
	}

	/** Drafts the email that sends the Resume and Cover Letter; kept as an editable result. */
	public Stored applicationEmail(UUID owner, UUID applicationId) {
		return run(owner, applicationId, CareerTask.EMAIL, Subject.NONE,
				(answer, given) -> CareerParsing.parseEmail(answer, given, linkedKinds(owner, applicationId), null),
				"Your posting, Knowledge, Stories or documents changed while the AI was working. Draft the email again.");
	}

	/** Drafts a follow-up to an employer that has not replied; refused until the Application is marked applied. */
	public Stored followUp(UUID owner, UUID applicationId) {
		if (applications.get(owner, applicationId).appliedOn() == null) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "Mark this Application as applied first.");
		}
		return run(owner, applicationId, CareerTask.FOLLOW_UP, Subject.NONE, (answer, given) -> CareerParsing.parseEmail(answer, given, Set.of(), null),
				"Your posting or Application changed while the AI was working. Draft the follow-up again.");
	}

	/** Drafts a thank-you after one interview, from its Debrief; 404 without a Debrief. */
	public Stored thankYou(UUID owner, UUID applicationId, int interviewSeq) {
		return run(owner, applicationId, CareerTask.THANK_YOU, Subject.interview(interviewSeq),
				(answer, given) -> CareerParsing.parseEmail(answer, given, Set.of(), interviewSeq),
				"Your Debrief, Knowledge or Stories changed while the AI was working. Draft the thank-you again.");
	}

	/** The kinds of document linked to the Application, as the prompt lists them: an attachment is limited to these. */
	private Set<String> linkedKinds(UUID owner, UUID applicationId) {
		return inputs.attachments(owner, applicationId).stream().map(Attachment::kind).collect(Collectors.toSet());
	}

	/**
	 * Saves the User's edit of an email result: the subject and body only. The inputs it was made from stay the same, so
	 * its out-of-date mark does not change.
	 */
	public Stored editEmail(UUID owner, UUID applicationId, UUID resultId, String subject, String body) {
		var text = subject.strip();
		if (text.isEmpty() || text.contains("\n") || text.contains("\r")) {
			throw new ApiException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST", "The subject must be one line.");
		}
		applications.get(owner, applicationId);
		tx.executeWithoutResult(status -> {
			var row = jdbc.sql("""
					select kind, data::text as data from career_results
					where id = :id and owner_id = :owner and item_id = :app and kind in ('EMAIL', 'FOLLOW_UP', 'THANK_YOU', 'REPLY') for update""")
					.param("id", resultId).param("owner", owner).param("app", applicationId)
					.query((rs, n) -> new String[] { rs.getString("kind"), rs.getString("data") }).optional()
					.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Result not found."));
			String edited;
			if (row[0].equals("REPLY")) {
				edited = json.writeValueAsString(json.readValue(row[1], Reply.class).withText(text, body.strip()));
			}
			else {
				var email = json.readValue(row[1], Email.class);
				edited = json.writeValueAsString(new Email(text, body.strip(), email.attach(), email.evidence(), email.interviewSeq()));
			}
			jdbc.sql("update career_results set data = :data::jsonb where id = :id and owner_id = :owner")
					.param("data", edited).param("id", resultId).param("owner", owner).update();
		});
		// shortcut: reads every result to return this one, upgrade to a single-row read when the Library grows long.
		return results(owner, applicationId).stream().filter(s -> s.id().equals(resultId)).findFirst().orElseThrow();
	}

	/**
	 * Accepts or rejects a waiting Draft or Tighten result. Accepting writes its text as the question's answer, but only
	 * if the answer is still the version the User saw.
	 */
	public void resolve(UUID owner, UUID applicationId, UUID resultId, boolean accept, int seenVersion) {
		applications.get(owner, applicationId);
		tx.executeWithoutResult(status -> {
			var row = jdbc.sql("""
					select data::text as data, resolution from career_results
					where id = :id and owner_id = :owner and item_id = :app and kind in ('DRAFT', 'TIGHTEN') for update""")
					.param("id", resultId).param("owner", owner).param("app", applicationId)
					.query((rs, n) -> new String[] { rs.getString("data"), rs.getString("resolution") }).optional()
					.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Result not found."));
			if (row[1] != null) throw new ApiException(HttpStatus.CONFLICT, "CONFLICT", "That result was already accepted or rejected.");
			if (accept) {
				var answer = json.readValue(row[0], Answer.class);
				var saved = jdbc.sql("""
						update application_questions set answer = :text, version = version + 1
						where id = :q and owner_id = :owner and item_id = :app and version = :seen""")
						.param("text", answer.text()).param("q", answer.questionId()).param("owner", owner).param("app", applicationId)
						.param("seen", seenVersion).update();
				if (saved == 0) {
					throw new ApiException(HttpStatus.CONFLICT, "CONFLICT", "The answer changed since you saw it. Reload and try again.");
				}
			}
			jdbc.sql("update career_results set resolution = :r where id = :id and owner_id = :owner")
					.param("r", accept ? "ACCEPTED" : "REJECTED").param("id", resultId).param("owner", owner).update();
		});
	}

	/**
	 * Every result of the Application, newest first. A Fit, a Prep, a Debrief summary, or a Draft or Tighten still waiting
	 * for Accept or Reject, is marked out of date when its inputs have changed; a decided answer and a practice attempt are history.
	 */
	public List<Stored> results(UUID owner, UUID applicationId) {
		applications.get(owner, applicationId);
		var rows = jdbc.sql("""
				select id, kind, data::text as data, input_fingerprint, resolution, created_at,
					exists (select 1 from career_changes c where c.result_id = career_results.id) as has_changes from career_results
				where owner_id = :owner and item_id = :app order by created_at desc, id""").param("owner", owner)
				.param("app", applicationId).query((rs, n) -> new Object[] { rs.getObject("id", UUID.class), rs.getString("kind"),
						rs.getString("data"), rs.getString("input_fingerprint"), rs.getString("resolution"),
						rs.getObject("created_at", OffsetDateTime.class).toInstant(), rs.getBoolean("has_changes") })
				.list();
		var current = new HashMap<String, String>();
		var stored = new ArrayList<Stored>();
		for (var r : rows) {
			var kind = (String) r[1];
			var data = (String) r[2];
			var resolution = (String) r[4];
			Object result;
			CareerTask task = null;
			Subject subject = Subject.NONE;
			switch (kind) {
				case "FIT" -> {
					result = json.readValue(data, Fit.class);
					task = CareerTask.FIT;
				}
				case "PREP" -> {
					var prep = json.readValue(data, Prep.class);
					result = prep;
					task = CareerTask.PREP;
					subject = Subject.interview(prep.interviewSeq());
				}
				case "DEBRIEF" -> {
					var summary = json.readValue(data, Summary.class);
					result = summary;
					task = CareerTask.DEBRIEF;
					subject = Subject.interview(summary.interviewSeq());
				}
				case "EMAIL", "FOLLOW_UP", "THANK_YOU" -> {
					var email = json.readValue(data, Email.class);
					result = email;
					task = switch (kind) {
						case "EMAIL" -> CareerTask.EMAIL;
						case "FOLLOW_UP" -> CareerTask.FOLLOW_UP;
						default -> CareerTask.THANK_YOU;
					};
					if (email.interviewSeq() != null) subject = new Subject(null, email.interviewSeq(), null, null, null);
				}
				case "REPLY" -> {
					var reply = json.readValue(data, Reply.class);
					result = reply;
					// A reply whose changes were applied or undone is history: it is never out of date.
					if (!((Boolean) r[6])) {
						task = CareerTask.REPLY;
						subject = Subject.message(reply.message());
					}
				}
				case "PRACTICE" -> result = json.readValue(data, Practice.class);
				default -> {
					var answer = json.readValue(data, Answer.class);
					result = answer;
					if (resolution == null) {
						task = kind.equals("DRAFT") ? CareerTask.DRAFT : CareerTask.TIGHTEN;
						subject = Subject.question(answer.questionId());
					}
				}
			}
			var outOfDate = false;
			if (task != null) {
				var t = task;
				var s = subject;
				var now = current.computeIfAbsent(kind + s, k -> {
					try {
						return inputs.gather(owner, applicationId, t, s).fingerprint();
					}
					catch (ApiException gone) {
						return ""; // the question, interview or Debrief was deleted
					}
				});
				outOfDate = !r[3].equals(now);
			}
			stored.add(new Stored((UUID) r[0], kind, result, resolution, outOfDate, (Instant) r[5]));
		}
		return stored;
	}

	/** What each cited id is now: forgotten, switched-off or deleted evidence no longer resolves and is left out. */
	public Map<UUID, Evidence> evidence(UUID owner, Set<UUID> ids) {
		var found = new HashMap<UUID, Evidence>();
		if (ids.isEmpty()) return found;
		jdbc.sql("select id, text from facts where owner_id = :owner and status = 'ACTIVE' and id in (:ids)").param("owner", owner)
				.param("ids", ids).query((rs, n) -> found.put(rs.getObject("id", UUID.class),
						new Evidence(rs.getObject("id", UUID.class), "FACT", rs.getString("text"))))
				.list();
		jdbc.sql("select id, type, title from items where owner_id = :owner and deleted_at is null and id in (:ids)")
				.param("owner", owner).param("ids", ids)
				.query((rs, n) -> found.put(rs.getObject("id", UUID.class), new Evidence(rs.getObject("id", UUID.class),
						rs.getString("type").equals("RESUME") ? "RESUME" : "STORY", rs.getString("title"))))
				.list();
		return found;
	}

	/** The latest Fit score of each listed Application that has one, for the List. */
	@Override
	public Map<UUID, Integer> matchScores(UUID owner, List<UUID> applicationIds) {
		var scores = new LinkedHashMap<UUID, Integer>();
		if (applicationIds.isEmpty()) return scores;
		jdbc.sql("""
				select distinct on (item_id) item_id, (data ->> 'score')::int as score from career_results
				where owner_id = :owner and kind = 'FIT' and item_id in (:ids) order by item_id, created_at desc""")
				.param("owner", owner).param("ids", applicationIds)
				.query((rs, n) -> scores.put(rs.getObject("item_id", UUID.class), rs.getInt("score"))).list();
		return scores;
	}

}

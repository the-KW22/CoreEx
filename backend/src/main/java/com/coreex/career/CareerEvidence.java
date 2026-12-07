package com.coreex.career;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.UUID;

import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import com.coreex.applications.Application;
import com.coreex.applications.Application.TimelineEntry;
import com.coreex.applications.ApplicationService;
import com.coreex.career.CareerResults.Attachment;
import com.coreex.career.CareerResults.Gathered;
import com.coreex.career.CareerResults.Question;
import com.coreex.career.CareerResults.Subject;
import com.coreex.common.ApiException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Reads what a Career task sends to the model. Every query carries the owner id. */
@Component
public class CareerEvidence {

	// shortcut: at most this many Facts and Stories go into a prompt, upgrade to choosing the relevant ones when a User holds more.
	private static final int MAX_FACTS = 300;

	private static final int MAX_STORIES = 20;

	private static final int STORY_MAX = 4_000;

	private static final int RESUME_MAX = 30_000;

	private final JdbcClient jdbc;

	private final ApplicationService applications;

	private final JsonMapper json = JsonMapper.builder().build();

	CareerEvidence(JdbcClient jdbc, ApplicationService applications) {
		this.jdbc = jdbc;
		this.applications = applications;
	}

	private static String esc(String text) {
		return text == null ? "" : text.replace("&", "&amp;").replace("<", "&lt;").replace("\"", "&quot;");
	}

	/** Reads the task's inputs for the User's Application; 404 when it is not theirs or is in the Trash. */
	Gathered gather(UUID owner, UUID applicationId, CareerTask task) {
		return gather(owner, applicationId, task, Subject.NONE);
	}

	/** The same for a task about one form question, interview or practice answer; 404 when it is not on this User's Application. */
	Gathered gather(UUID owner, UUID applicationId, CareerTask task, Subject subject) {
		var application = applications.get(owner, applicationId);
		var questionId = subject.questionId();
		var data = new StringBuilder();
		var ids = new LinkedHashSet<UUID>();
		for (var input : task.inputs()) {
			switch (input) {
				case POSTING -> data.append("<posting>\n").append(esc(application.postingText())).append("\n</posting>\n");
				case RESUME -> jdbc.sql("""
						select i.id, c.plain_text, c.version from application_linked_documents d
						join items i on i.id = d.item_id join resume_contents c on c.item_id = i.id
						where d.owner_id = :owner and d.application_id = :app and d.kind = 'RESUME' and i.deleted_at is null""")
						.param("owner", owner).param("app", applicationId).query((rs, n) -> {
							var id = rs.getObject("id", UUID.class);
							ids.add(id);
							data.append("<resume id=\"").append(id).append("\" version=\"").append(rs.getInt("version")).append("\">\n")
									.append(esc(CareerParsing.cut(rs.getString("plain_text"), RESUME_MAX))).append("\n</resume>\n");
							return id;
						}).list();
				// Only ACTIVE Facts: a switched-off Fact is never sent, and a forgotten one no longer exists.
				case KNOWLEDGE -> jdbc.sql("""
						select id, category, text from facts where owner_id = :owner and status = 'ACTIVE' order by id limit :max""")
						.param("owner", owner).param("max", MAX_FACTS).query((rs, n) -> {
							var id = rs.getObject("id", UUID.class);
							ids.add(id);
							data.append("<fact id=\"").append(id).append("\" category=\"").append(rs.getString("category")).append("\">")
									.append(esc(rs.getString("text"))).append("</fact>\n");
							return id;
						}).list();
				case STORIES -> jdbc.sql("""
						select i.id, i.title, c.body, c.version from items i join note_contents c on c.item_id = i.id
						where i.owner_id = :owner and i.type = 'NOTE' and i.deleted_at is null and c.story
						order by i.id limit :max""").param("owner", owner).param("max", MAX_STORIES).query((rs, n) -> {
							var id = rs.getObject("id", UUID.class);
							ids.add(id);
							data.append("<story id=\"").append(id).append("\" version=\"").append(rs.getInt("version")).append("\" title=\"")
									.append(esc(rs.getString("title"))).append("\">\n").append(esc(CareerParsing.cut(rs.getString("body"), STORY_MAX)))
									.append("\n</story>\n");
							return id;
						}).list();
				case APPLICATION -> {
					data.append("<application company=\"").append(esc(application.company())).append("\" role=\"").append(esc(application.role()))
							.append("\" stage=\"").append(application.stage()).append("\" appliedOn=\"")
							.append(application.appliedOn() == null ? "" : application.appliedOn().toString()).append("\">\n");
					for (var e : application.timeline()) {
						data.append("<entry type=\"").append(e.type()).append("\" at=\"").append(e.at()).append("\">").append(esc(e.text()))
								.append("</entry>\n");
					}
					data.append("</application>\n");
				}
				case ATTACHMENTS -> {
					data.append("<attachments>");
					for (var d : attachments(owner, applicationId)) {
						data.append("<file kind=\"").append(d.kind()).append("\">").append(esc(d.title())).append("</file>");
					}
					data.append("</attachments>\n");
				}
				case QUESTION -> {
					var q = question(owner, applicationId, questionId);
					data.append("<question limit=\"").append(q.limitValue() == null ? "none" : q.limitValue() + " " + q.limitUnit().toLowerCase())
							.append("\">").append(esc(q.text())).append("</question>\n");
				}
				case ANSWER -> data.append("<answer>").append(esc(question(owner, applicationId, questionId).answer())).append("</answer>\n");
				case INTERVIEW -> {
					var entry = interview(application, subject.interviewSeq());
					data.append("<interview kind=\"").append(esc(entry.kind())).append("\" at=\"").append(entry.at()).append("\">")
							.append(esc(entry.text())).append("</interview>\n");
				}
				case PRACTICE -> data.append("<practice question=\"").append(esc(subject.practiceQuestion())).append("\">")
						.append(esc(subject.practiceAnswer())).append("</practice>\n");
				case DEBRIEF -> {
					interview(application, subject.interviewSeq());
					var found = jdbc.sql("""
							select notes, questions::text as questions from interview_debriefs
							where owner_id = :owner and item_id = :app and interview_seq = :seq""")
							.param("owner", owner).param("app", applicationId).param("seq", subject.interviewSeq())
							.query((rs, n) -> new String[] { rs.getString("notes"), rs.getString("questions") }).optional()
							.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Write the Debrief first."));
					data.append("<debrief>\n").append(esc(found[0])).append('\n');
					for (JsonNode asked : json.readTree(found[1])) {
						data.append("<asked landed=\"").append(esc(asked.path("landed").asString(""))).append("\">")
								.append(esc(asked.path("question").asString(""))).append(" | ").append(esc(asked.path("note").asString("")))
								.append("</asked>\n");
					}
					data.append("</debrief>\n");
				}
				case MESSAGE -> data.append("<message>\n").append(esc(subject.message())).append("\n</message>\n");
					case OFFER -> jdbc.sql("""
							select base_pay, currency, pay_period, bonus, equity, benefits, start_date, place, office_days, respond_by
							from offers where owner_id = :owner and item_id = :app order by created_at desc, id limit 1""")
							.param("owner", owner).param("app", applicationId).query((rs, n) -> offerText(rs)).optional()
							.filter(text -> !text.isEmpty()).ifPresent(text -> data.append("<offer>\n").append(esc(text)).append("\n</offer>\n"));
					case PREFERENCES -> jdbc.sql("""
						select target_roles, places, min_base_pay, currency, pay_period, office_days, notice_period
						from career_preferences where owner_id = :owner""").param("owner", owner).query((rs, n) -> {
							data.append("<preferences>target roles: ").append(esc(rs.getString("target_roles"))).append("; places: ")
									.append(esc(String.join(", ", (String[]) rs.getArray("places").getArray()))).append("; minimum base pay: ")
									.append(rs.getBigDecimal("min_base_pay")).append(' ').append(rs.getString("currency")).append(" per ")
									.append(rs.getString("pay_period")).append("; office days: ").append(rs.getObject("office_days"))
									.append("; notice: ").append(esc(rs.getString("notice_period"))).append("</preferences>\n");
							return 0;
						}).list();
			}
		}
		var text = data.toString();
		return new Gathered(text, ids, fingerprint(text));
	}

	/** The documents linked to the Application: a sent one under the title it was sent with, otherwise its live title; trashed ones are left out. */
	List<Attachment> attachments(UUID owner, UUID applicationId) {
		return jdbc.sql("""
				select d.kind, case when d.sent_at is not null then d.sent_title else i.title end as title
				from application_linked_documents d left join items i on i.id = d.item_id
				where d.owner_id = :owner and d.application_id = :app and (d.sent_at is not null or i.deleted_at is null)
				order by d.kind""")
				.param("owner", owner).param("app", applicationId)
				.query((rs, n) -> new Attachment(rs.getString("kind"), rs.getString("title"))).list();
	}

	/** The INTERVIEW entry of the timeline with this seq; 404 when there is none. */
	public static TimelineEntry interview(Application application, Integer seq) {
		return application.timeline().stream().filter(e -> e.type().equals("INTERVIEW") && seq != null && e.seq() == seq).findFirst()
				.orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Interview not found."));
	}

	public Question question(UUID owner, UUID applicationId, UUID id) {
		if (id == null) throw new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Question not found.");
		return jdbc.sql("""
				select q.id, q.question, q.limit_unit, q.limit_value, q.answer, q.version from application_questions q
				join items i on i.id = q.item_id and i.owner_id = q.owner_id
				where q.id = :id and q.owner_id = :owner and q.item_id = :app and i.deleted_at is null""")
				.param("id", id).param("owner", owner).param("app", applicationId)
				.query((rs, n) -> new Question(rs.getObject("id", UUID.class), rs.getString("question"), rs.getString("limit_unit"),
						rs.getObject("limit_value", Integer.class), rs.getString("answer"), rs.getInt("version")))
				.optional().orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "Question not found."));
	}

	private static String fingerprint(String text) {
		try {
			return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));
		}
		catch (java.security.NoSuchAlgorithmException e) {
			throw new IllegalStateException(e);
		}
	}

	/** The terms of the latest Offer, one "name: value" line each; an unknown term is left out. */
	private static String offerText(java.sql.ResultSet rs) throws java.sql.SQLException {
		var fields = new LinkedHashMap<String, Object>();
		fields.put("base pay", rs.getBigDecimal("base_pay"));
		fields.put("currency", rs.getString("currency"));
		fields.put("pay period", rs.getString("pay_period"));
		fields.put("bonus", rs.getString("bonus"));
		fields.put("equity", rs.getString("equity"));
		fields.put("benefits", rs.getString("benefits"));
		fields.put("start date", rs.getObject("start_date", LocalDate.class));
		fields.put("place", rs.getString("place"));
		fields.put("office days a week", rs.getObject("office_days"));
		fields.put("reply by", rs.getObject("respond_by", LocalDate.class));
		var lines = new ArrayList<String>();
		fields.forEach((name, value) -> {
			if (value != null) lines.add(name + ": " + value);
		});
		return String.join("\n", lines);
	}

}

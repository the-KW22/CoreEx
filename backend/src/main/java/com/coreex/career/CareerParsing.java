package com.coreex.career;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

import org.springframework.http.HttpStatus;

import com.coreex.applications.Application.Stage;
import com.coreex.career.CareerResults.Answer;
import com.coreex.career.CareerResults.Change;
import com.coreex.career.CareerResults.Email;
import com.coreex.career.CareerResults.Fit;
import com.coreex.career.CareerResults.Kind;
import com.coreex.career.CareerResults.Plan;
import com.coreex.career.CareerResults.Point;
import com.coreex.career.CareerResults.Practice;
import com.coreex.career.CareerResults.Prep;
import com.coreex.career.CareerResults.Question;
import com.coreex.career.CareerResults.Quote;
import com.coreex.career.CareerResults.Reply;
import com.coreex.career.CareerResults.Requirement;
import com.coreex.career.CareerResults.Summary;
import com.coreex.career.CareerResults.Verdict;
import com.coreex.common.ApiException;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** Checks what the model (or an agent) answered before any of it is kept. */
final class CareerParsing {

	private CareerParsing() {
	}

	static String cut(String text, int max) {
		return text.length() > max ? text.substring(0, max) : text;
	}

	/** A Draft: some text, with only the evidence ids that were given. */
	static Answer parseDraft(UUID questionId, String answer, Set<UUID> given) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			var text = root.path("draft").asString("").trim();
			if (text.isEmpty() || !root.path("draft").isString()) throw new IllegalArgumentException();
			var cited = new LinkedHashSet<UUID>();
			for (JsonNode e : root.path("evidence")) {
				try {
					var id = UUID.fromString(e.asString(""));
					if (given.contains(id)) cited.add(id);
				}
				catch (IllegalArgumentException ignored) {
					// Not an id at all: dropped like one that was not given.
				}
			}
			return new Answer(questionId, cut(text, 20_000), List.copyOf(cited));
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	/** A Tighten: shorter than the answer it came from and within the limit, or it is refused and nothing is saved. */
	static Answer parseTighten(Question question, String answer) {
		String text;
		try {
			text = JsonMapper.builder().build().readTree(answer).path("tightened").asString("").trim();
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
		var unit = question.limitUnit() == null ? null : AnswerLimits.Unit.valueOf(question.limitUnit());
		var current = question.answer().strip();
		if (text.isEmpty() || text.codePointCount(0, text.length()) >= current.codePointCount(0, current.length())
				|| !AnswerLimits.within(unit, question.limitValue(), text)) {
			throw badAnswer();
		}
		return new Answer(question.id(), text, List.of());
	}

	/**
	 * An email: a one-line subject and a body within the limits, or the answer is refused. The documents it attaches are
	 * limited to the kinds linked on the Application, and evidence to the ids that were given; anything else is dropped.
	 */
	static Email parseEmail(String answer, Set<UUID> given, Set<String> linked, Integer interviewSeq) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			var subject = root.path("subject");
			var body = root.path("body");
			if (!subject.isString() || !body.isString() || !root.path("attach").isArray() || !root.path("evidence").isArray()) {
				throw new IllegalArgumentException();
			}
			var text = subject.asString().strip();
			var bodyText = body.asString().strip();
			if (text.isEmpty() || text.length() > 200 || text.contains("\n") || text.contains("\r")) throw new IllegalArgumentException();
			if (bodyText.isEmpty() || bodyText.length() > 5_000) throw new IllegalArgumentException();
			var attach = new LinkedHashSet<String>();
			for (JsonNode a : root.path("attach")) {
				var kind = a.asString("");
				if (!kind.equals("RESUME") && !kind.equals("COVER_LETTER")) throw new IllegalArgumentException();
				if (linked.contains(kind)) attach.add(kind);
			}
			var cited = new LinkedHashSet<UUID>();
			for (JsonNode e : root.path("evidence")) {
				try {
					var id = UUID.fromString(e.asString(""));
					if (given.contains(id)) cited.add(id);
				}
				catch (IllegalArgumentException ignored) {
					// Not an id at all: dropped like one that was not given.
				}
			}
			return new Email(text, bodyText, List.copyOf(attach), List.copyOf(cited), interviewSeq);
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	private static final int MAX_CHANGES = 5;

	private static final Set<String> STAGES = Set.of("SCREENING", "INTERVIEW", "OFFER", "CLOSED");

	private static final Set<String> CLOSE_REASONS = Set.of("ACCEPTED", "NOT_SELECTED", "WITHDREW", "ACCEPTED_ANOTHER", "NO_RESPONSE");

	private static final Pattern TIME = Pattern.compile("\\d{2}:\\d{2}");

	/**
	 * The reply, checked: a broken shape, an empty subject or an empty body is refused and nothing is saved; a cited id that
	 * was not given is dropped; and a change that is not valid is dropped, so the rest of the reply still stands.
	 */
	static Reply parseReply(String message, String answer, Set<UUID> given, Stage current, LocalDate today) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			var subject = root.path("replySubject");
			var body = root.path("replyBody");
			if (!subject.isString() || !body.isString() || !root.path("asks").isArray() || !root.path("unconfirmed").isArray()
					|| !root.path("evidence").isArray() || !root.path("changes").isArray()) {
				throw new IllegalArgumentException();
			}
			var text = cut(subject.asString().replaceAll("\\s+", " ").strip(), 200);
			var bodyText = body.asString().strip();
			if (text.isEmpty() || bodyText.isEmpty() || bodyText.length() > 5_000) throw new IllegalArgumentException();
			var changes = new ArrayList<Change>();
			for (JsonNode c : root.path("changes")) {
				if (changes.size() == MAX_CHANGES) break;
				var change = parseChange(c, current, today);
				if (change != null) changes.add(change);
			}
			return new Reply(message, listed(root.path("asks"), 10, 300), listed(root.path("unconfirmed"), 10, 300), text, bodyText,
					cited(root.path("evidence"), given), List.copyOf(changes));
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	/** One proposed change, checked, or null when it is not valid: it is dropped and the rest of the reply stands. */
	static Change parseChange(JsonNode c, Stage current, LocalDate today) {
		var why = cut(c.path("why").asString("").strip(), 300);
		var stage = blank(c.path("stage"));
		var reason = blank(c.path("closeReason"));
		var date = blank(c.path("date"));
		var time = blank(c.path("time"));
		return switch (c.path("type").asString("")) {
			case "STAGE" -> {
				// Only the four Stages a reply can move to: Saved and Applied are never proposed.
				if (stage == null || !STAGES.contains(stage) || Stage.valueOf(stage) == current) yield null;
				if (stage.equals("CLOSED") && (reason == null || !CLOSE_REASONS.contains(reason))) yield null;
				var on = isoDate(date);
				if (date != null && (on == null || on.isAfter(today))) yield null;
				yield new Change("STAGE", why, stage, stage.equals("CLOSED") ? reason : null, date, null, null);
			}
			case "FOLLOW_UP" -> {
				var on = isoDate(date);
				if (on == null || on.isBefore(today)) yield null;
				if (time != null && (!TIME.matcher(time).matches() || timeOf(time) == null)) yield null;
				yield new Change("FOLLOW_UP", why, null, null, date, time, null);
			}
			case "OFFER" -> {
				var offer = offerFields(c.path("offer"));
				yield offer.isEmpty() ? null : new Change("OFFER", why, null, null, null, null, offer);
			}
			default -> null;
		};
	}

	/** The terms a change proposes, each checked the way the Offer form checks it; an invalid term is left out and the rest stand. */
	static Map<String, Object> offerFields(JsonNode o) {
		var terms = new LinkedHashMap<String, Object>();
		var pay = decimal(blank(o.path("basePay")));
		if (pay != null && pay.signum() >= 0 && pay.scale() <= 2 && pay.precision() - pay.scale() <= 12) {
			terms.put("basePay", pay.toPlainString());
		}
		var currency = blank(o.path("currency"));
		if (currency != null && currency.toUpperCase(Locale.ROOT).matches("[A-Z]{3}")) terms.put("currency", currency.toUpperCase(Locale.ROOT));
		var period = blank(o.path("payPeriod"));
		if (period != null && Set.of("YEAR", "MONTH", "HOUR").contains(period.toUpperCase(Locale.ROOT))) {
			terms.put("payPeriod", period.toUpperCase(Locale.ROOT));
		}
		for (var name : List.of("bonus", "equity", "benefits", "place")) {
			var value = blank(o.path(name));
			if (value != null && value.length() <= 2000) terms.put(name, value);
		}
		var start = isoDate(blank(o.path("startDate")));
		if (start != null) terms.put("startDate", start.toString());
		var days = blank(o.path("officeDays"));
		if (days != null && days.matches("[0-5]")) terms.put("officeDays", days);
		var respond = isoDate(blank(o.path("respondBy")));
		if (respond != null) terms.put("respondBy", respond.toString());
		return terms;
	}

	private static String blank(JsonNode node) {
		var text = node.isMissingNode() || node.isNull() ? "" : node.asString("").strip();
		return text.isEmpty() ? null : text;
	}

	private static LocalDate isoDate(String text) {
		if (text == null) return null;
		try {
			return LocalDate.parse(text);
		}
		catch (DateTimeParseException e) {
			return null;
		}
	}

	private static LocalTime timeOf(String text) {
		try {
			return LocalTime.parse(text);
		}
		catch (DateTimeParseException e) {
			return null;
		}
	}

	private static BigDecimal decimal(String text) {
		if (text == null) return null;
		try {
			return new BigDecimal(text);
		}
		catch (NumberFormatException e) {
			return null;
		}
	}

	private static List<String> listed(JsonNode array, int max, int length) {
		var out = new ArrayList<String>();
		for (JsonNode e : array) {
			if (e.isString() && !e.asString().isBlank() && out.size() < max) out.add(cut(e.asString().strip(), length));
		}
		return List.copyOf(out);
	}

	/** The ids that were given, in the order cited; anything else is dropped. */
	private static List<UUID> cited(JsonNode ids, Set<UUID> given) {
		var cited = new LinkedHashSet<UUID>();
		for (JsonNode e : ids) {
			try {
				var id = UUID.fromString(e.asString(""));
				if (given.contains(id)) cited.add(id);
			}
			catch (IllegalArgumentException ignored) {
				// Not an id at all: dropped like one that was not given.
			}
		}
		return List.copyOf(cited);
	}

	private static ApiException badAnswer() {
		return new ApiException(HttpStatus.BAD_GATEWAY, "AI_BAD_ANSWER",
				"The AI answered in a form CoreEx could not use, so nothing was saved. Try again.");
	}

	private static List<String> strings(JsonNode array, int max, int length) {
		if (!array.isArray()) throw new IllegalArgumentException();
		var out = new ArrayList<String>();
		for (JsonNode e : array) {
			if (!e.isString()) throw new IllegalArgumentException();
			var text = e.asString().trim();
			if (!text.isEmpty() && out.size() < max) out.add(cut(text, length));
		}
		if (out.isEmpty()) throw new IllegalArgumentException();
		return out;
	}

	/** Interview prep: a point to stress with no evidence the prompt contained is dropped, never shown as supported. */
	static Prep parsePrep(int seq, String answer, Set<UUID> given) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			var stress = new ArrayList<Point>();
			if (!root.path("stress").isArray()) throw new IllegalArgumentException();
			for (JsonNode s : root.path("stress")) {
				var point = s.path("point").asString("").trim();
				var cited = new LinkedHashSet<UUID>();
				for (JsonNode e : s.path("evidence")) {
					try {
						var id = UUID.fromString(e.asString(""));
						if (given.contains(id)) cited.add(id);
					}
					catch (IllegalArgumentException ignored) {
						// Not an id at all: dropped like one that was not given.
					}
				}
				if (!point.isEmpty() && !cited.isEmpty() && stress.size() < 6) stress.add(new Point(cut(point, 500), List.copyOf(cited)));
			}
			return new Prep(seq, strings(root.path("plan"), 8, 300), cut(root.path("about").asString("").trim(), 1_500), stress,
					strings(root.path("ask"), 8, 300), strings(root.path("practice"), 10, 300));
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	private static String squash(String text) {
		return text.replaceAll("\\s+", " ").trim();
	}

	/** Practice feedback: a quote is kept only if those exact words (spaces aside) are in the answer that was typed. */
	static Practice parsePractice(String question, String typed, String answer) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			var strengthen = root.path("strengthen").asString("").trim();
			if (!root.path("works").isArray() || strengthen.isEmpty()) throw new IllegalArgumentException();
			var haystack = squash(typed);
			var works = new ArrayList<Quote>();
			for (JsonNode w : root.path("works")) {
				var quote = squash(w.path("quote").asString(""));
				if (!quote.isEmpty() && haystack.contains(quote) && works.size() < 3) {
					works.add(new Quote(cut(quote, 500), cut(w.path("why").asString("").trim(), 300)));
				}
			}
			return new Practice(question, typed, works, cut(strengthen, 800));
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	static Summary parseSummary(int seq, String answer) {
		try {
			return new Summary(seq, strings(JsonMapper.builder().build().readTree(answer).path("improve"), 5, 300));
		}
		catch (RuntimeException e) {
			throw badAnswer();
		}
	}

	/**
	 * The answer, checked: a broken shape or an unknown kind, verdict or plan is refused; a cited id that was not given is dropped, and a
	 * requirement left with no evidence becomes MISSING. Any score in the answer is ignored: it is worked out from the verdicts. Text is cut to its limit.
	 */
	static Fit parseFit(String answer, Set<UUID> given, String source) {
		try {
			var root = JsonMapper.builder().build().readTree(answer);
			if (!root.path("requirements").isArray() || root.path("requirements").size() > 15) {
				throw new IllegalArgumentException();
			}
			var requirements = new ArrayList<Requirement>();
			for (JsonNode r : root.path("requirements")) {
				var text = r.path("requirement").asString("").trim();
				if (text.isEmpty() || !r.path("verdict").isString() || !r.path("kind").isString()) throw new IllegalArgumentException();
				var cited = new LinkedHashSet<UUID>();
				for (JsonNode e : r.path("evidence")) {
					try {
						var id = UUID.fromString(e.asString(""));
						if (given.contains(id)) cited.add(id);
					}
					catch (IllegalArgumentException ignored) {
						// Not an id at all: dropped like one that was not given.
					}
				}
				var verdict = Verdict.valueOf(r.path("verdict").asString());
				// Evidence rule: a requirement is only shown as met when something the User gave shows it.
				if (cited.isEmpty()) verdict = Verdict.MISSING;
				var kind = Kind.valueOf(r.path("kind").asString());
				var plan = r.path("plan").isString() ? Plan.valueOf(r.path("plan").asString()) : Plan.NONE;
				var confirm = cut(r.path("confirm").asString("").trim(), 300);
				// Only a GATE the evidence does not show asks the User anything.
				if (kind != Kind.GATE || verdict == Verdict.SUPPORTED) confirm = "";
				requirements.add(new Requirement(cut(text, 500), verdict, List.copyOf(cited), cut(r.path("note").asString("").trim(), 500),
						kind, verdict == Verdict.SUPPORTED ? Plan.NONE : plan, cut(r.path("planNote").asString("").trim(), 300), confirm));
			}
			return new Fit(CareerResults.score(requirements), cut(root.path("question").asString("").trim(), 500), requirements,
					lines(root.path("priorities"), 5, 300), lines(root.path("keywords"), 20, 60), source);
		}
		catch (RuntimeException e) {
			if (e instanceof ApiException api) throw api;
			throw new ApiException(HttpStatus.BAD_GATEWAY, "AI_BAD_ANSWER",
					"The AI answered in a form CoreEx could not use, so nothing was saved. Try again.");
		}
	}

	/** Up to {@code max} distinct non-blank strings of an array, each cut to {@code length}; anything else is left out. */
	private static List<String> lines(JsonNode array, int max, int length) {
		var out = new ArrayList<String>();
		if (!array.isArray()) return out;
		for (JsonNode n : array) {
			var text = cut(n.asString("").trim(), length);
			if (!text.isEmpty() && !out.contains(text) && out.size() < max) out.add(text);
		}
		return out;
	}

}

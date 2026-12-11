package com.coreex.career;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/** What a Career task is given and what it makes. Results are stored as JSON of these records: keep the field names. */
public final class CareerResults {

	private CareerResults() {
	}

	public enum Verdict { SUPPORTED, PARTLY, MISSING }

	/** What a prompt was built from: its text, the ids it may cite and the hash of the text. */
	record Gathered(String data, Set<UUID> ids, String fingerprint) {
	}

	/** MUST and GATE weigh 2 in the score, NICE weighs 1. A GATE is a condition the posting asks of everyone (work rights, a language). */
	public enum Kind { MUST, NICE, GATE }

	/** What to do about a gap: present it truthfully, close it fast, or do not claim it. NONE for a requirement that needs no plan. */
	public enum Plan { NONE, FRAME, CLOSE, DO_NOT_CLAIM }

	/**
	 * {@code kind}, {@code plan}, {@code planNote} and {@code confirm} are null or empty in a Fit result stored before the
	 * analysis fields existed. {@code confirm} is a question for the User, set on a GATE the evidence does not show.
	 */
	public record Requirement(String requirement, Verdict verdict, List<UUID> evidence, String note, Kind kind, Plan plan, String planNote,
			String confirm) {
	}

	/**
	 * What is stored for a Fit result; the evidence is ids only, so a forgotten Fact leaves no words behind. The score is worked out
	 * from the verdicts ({@link #score}), never taken from the model or an agent. {@code source} is COREEX, or AGENT when the
	 * User's own agent saved it over MCP; null in an older result. {@code priorities} and {@code keywords} are empty in an older result.
	 */
	public record Fit(int score, String question, List<Requirement> requirements, List<String> priorities, List<String> keywords, String source) {

		public Fit {
			priorities = priorities == null ? List.of() : priorities;
			keywords = keywords == null ? List.of() : keywords;
		}
	}

	/** The points and the most they could be, in half points: SUPPORTED 1, PARTLY 0.5, MISSING 0, times 2 for MUST and GATE and 1 for NICE. */
	public static int[] points(List<Requirement> requirements) {
		int got = 0;
		int most = 0;
		for (var r : requirements) {
			if (r.kind() == null) continue;
			int weight = r.kind() == Kind.NICE ? 1 : 2;
			most += weight * 2;
			got += weight * switch (r.verdict()) {
				case SUPPORTED -> 2;
				case PARTLY -> 1;
				case MISSING -> 0;
			};
		}
		return new int[] { got, most };
	}

	/** The score from 0 to 100: the points over the most they could be, rounded; 0 when there is nothing to score. */
	public static int score(List<Requirement> requirements) {
		var p = points(requirements);
		return p[1] == 0 ? 0 : (int) Math.round(100.0 * p[0] / p[1]);
	}

	/** What is stored for a Draft or Tighten result: the proposed text, and for a Draft the evidence it cited (ids only). */
	public record Answer(UUID questionId, String text, List<UUID> evidence) {
	}

	/** One thing to stress in an interview, with the evidence ids that show it. */
	public record Point(String point, List<UUID> evidence) {
	}

	/** What is stored for Interview prep: for one interview of the Application, ids only for evidence. */
	public record Prep(int interviewSeq, List<String> plan, String about, List<Point> stress, List<String> ask, List<String> practice) {
	}

	public record Quote(String quote, String why) {
	}

	/** One practice attempt: the question, the typed answer, and feedback whose quotes were all found in that answer. */
	public record Practice(String question, String answer, List<Quote> works, String strengthen) {
	}

	/** The AI summary of a Debrief. */
	public record Summary(int interviewSeq, List<String> improve) {
	}

	/**
	 * An Application email: the text the User copies or opens in their own mail app, the documents it names to attach, and
	 * the evidence it relied on. {@code interviewSeq} is set for a thank-you. The text is editable; the inputs are not.
	 */
	public record Email(String subject, String body, List<String> attach, List<UUID> evidence, Integer interviewSeq) {
	}

	/**
	 * What a reply result holds: what the employer's email asks, what it leaves unconfirmed, a reply draft (its subject and body
	 * may be edited by the User), the evidence the draft relies on (ids only) and the changes it proposes. The email is kept as
	 * its stripped text, the only copy stored.
	 */
	public record Reply(String message, List<String> asks, List<String> unconfirmed, String subject, String body, List<UUID> evidence,
			List<Change> changes) {

		/** The same reply with the User's edited subject and body; nothing else changes. */
		public Reply withText(String text, String bodyText) {
			return new Reply(message, asks, unconfirmed, text, bodyText, evidence, changes);
		}
	}

	/** A change a reply proposes: STAGE (stage, closeReason, date), FOLLOW_UP (date, time) or OFFER (offer terms); the rest is null. */
	public record Change(String type, String why, String stage, String closeReason, String date, String time, Map<String, Object> offer) {
	}

	/** A document linked to the Application, as the prompt names it: its kind and the title it was sent under (or its live title). */
	record Attachment(String kind, String title) {
	}

	/**
	 * What a task made: a {@link Fit}, {@link Answer}, {@link Prep}, {@link Practice}, {@link Summary} or {@link Email}.
	 * {@code resolution} is null while an answer is waiting for Accept or Reject.
	 */
	public record Stored(UUID id, String kind, Object result, String resolution, boolean outOfDate, Instant createdAt) {

		public Fit fit() {
			return result instanceof Fit f ? f : null;
		}

		public Email email() {
			return result instanceof Email e ? e : null;
		}

		public Reply reply() {
			return result instanceof Reply r ? r : null;
		}

		public Answer answer() {
			return result instanceof Answer a ? a : null;
		}

		public Prep prep() {
			return result instanceof Prep p ? p : null;
		}

		public Practice practice() {
			return result instanceof Practice p ? p : null;
		}

		public Summary summary() {
			return result instanceof Summary s ? s : null;
		}

	}

	/** What a task is about besides the Application: a form question, an interview, or a practice question and answer. */
	record Subject(UUID questionId, Integer interviewSeq, String practiceQuestion, String practiceAnswer, String message) {

		static final Subject NONE = new Subject(null, null, null, null, null);

		static Subject question(UUID id) {
			return new Subject(id, null, null, null, null);
		}

		static Subject interview(int seq) {
			return new Subject(null, seq, null, null, null);
		}

		static Subject message(String text) {
			return new Subject(null, null, null, null, text);
		}

	}

	/** One form question of an Application, with the answer so far. */
	public record Question(UUID id, String text, String limitUnit, Integer limitValue, String answer, int version) {
	}

	/** Where one proposed change of a reply stands. */
	public record State(String state, boolean canUndo) {
	}

	public record Evidence(UUID id, String kind, String label) {
	}

}

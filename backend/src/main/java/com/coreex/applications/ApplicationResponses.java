package com.coreex.applications;

import java.time.DateTimeException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.media.Schema;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

import com.coreex.applications.Application.CloseReason;
import com.coreex.applications.Application.Stage;
import com.coreex.identity.User;

/** The shape an Application is answered in, shared by the Application controllers. */
@Component
class ApplicationResponses {

	record TimelineEntryResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "STAGE, NOTE, FOLLOWED_UP, REPLIED or INTERVIEW") String type,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "The Stage moved to; only for STAGE") Stage stage,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The display date, at 12:00 UTC") Instant at,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The order it was written in; names the entry in the edit and delete calls") int seq,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "The note; only for NOTE. An interview's notes") String text,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "PHONE, VIDEO, ONSITE or OTHER; only for INTERVIEW, whose at is its exact start") String kind) {
	}

	record NextStepResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) NextStep.Kind kind,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "Ready to show, with any time already in the User's timezone") String label,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "When it became or becomes due; empty for Closed and Waiting") Instant dueAt,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "True when it needs the User now: what Needs you lists") boolean due) {

		static NextStepResponse of(NextStep n) {
			return new NextStepResponse(n.kind(), n.label(), n.dueAt(), n.due());
		}

	}

	record ApplicationResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) UUID id,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String title,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String company,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String role,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String location,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String postingUrl,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String postingText,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) Stage stage,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "Why it closed; only when Closed") CloseReason closeReason,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true,
					description = "When the Application first moved into Applied, at 12:00 UTC") Instant appliedOn,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true,
					description = "Where the no-reply clock starts: the later of the applied date and the last follow-up or reply. Empty until applied") Instant noReplySince,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "The follow-up reminder's day") LocalDate reminderOn,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true, description = "The reminder's time; empty means 09:00 in the User's timezone") LocalTime reminderTime,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "What this Application needs from the User now, in the timezone sent as X-Timezone") NextStepResponse nextStep,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) List<TimelineEntryResponse> timeline,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) int version,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, nullable = true) UUID folderId,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) Instant createdAt,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) Instant updatedAt) {

		static ApplicationResponse of(Application a, NextStep next) {
			return new ApplicationResponse(a.id(), a.title(), a.company(), a.role(), a.location(), a.postingUrl(),
					a.postingText(), a.stage(), a.closeReason(), a.appliedOn(), a.noReplySince(),
					a.reminderOn(), a.reminderTime(), NextStepResponse.of(next),
					a.timeline().stream().map(e -> new TimelineEntryResponse(e.type(), e.stage(), e.at(), e.seq(), e.text(), e.kind())).toList(),
					a.version(), a.folderId(), a.createdAt(), a.updatedAt());
		}

	}

	private final ApplicationService applications;

	private final HttpServletRequest request;

	ApplicationResponses(ApplicationService applications, HttpServletRequest request) {
		this.applications = applications;
		this.request = request;
	}

	/** The User's timezone as the page sent it; UTC when it is missing or not a zone. */
	ZoneId zone() {
		var sent = request.getHeader("X-Timezone");
		try {
			return sent == null ? ZoneId.of("UTC") : ZoneId.of(sent);
		}
		catch (DateTimeException e) {
			return ZoneId.of("UTC");
		}
	}

	ApplicationResponse respond(Application a) {
		return ApplicationResponse.of(a, applications.nextStep(a, zone()));
	}

}

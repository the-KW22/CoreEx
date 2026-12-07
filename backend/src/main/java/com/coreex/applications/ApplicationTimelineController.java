package com.coreex.applications;

import static com.coreex.applications.ApplicationController.MAX_NOTE;
import static com.coreex.applications.ApplicationController.NO_NUL;

import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.coreex.applications.Application.EntryType;
import com.coreex.applications.Application.InterviewKind;
import com.coreex.applications.Application.Stage;
import com.coreex.applications.ApplicationResponses.ApplicationResponse;
import com.coreex.common.ErrorBody;
import com.coreex.identity.CurrentUserInterceptor;
import com.coreex.identity.User;

@RestController
@RequestMapping(value = "/api/applications", produces = MediaType.APPLICATION_JSON_VALUE)
// The OpenAPI tag comes from the class name; keep the one these endpoints have always had.
@Tag(name = "application-controller")
class ApplicationTimelineController {

	private static final String JSON = MediaType.APPLICATION_JSON_VALUE;

	private final ApplicationService applications;

	private final ApplicationResponses responses;

	ApplicationTimelineController(ApplicationService applications, ApplicationResponses responses) {
		this.applications = applications;
		this.responses = responses;
	}

	record AddEntryRequest(@NotNull EntryType type,
			@Size(max = MAX_NOTE) @Pattern(regexp = NO_NUL) @Schema(nullable = true, description = "The note; required for NOTE, ignored otherwise") String text,
			@Schema(nullable = true, description = "The day it happened, never a future one. Empty means today") LocalDate date,
			@NotNull Integer version) {
	}

	record InterviewRequest(
			@NotNull @Schema(description = "The exact start. The page turns the User's local time into this, and back") Instant startsAt,
			@NotNull InterviewKind kind,
			@Size(max = MAX_NOTE) @Pattern(regexp = NO_NUL) @Schema(nullable = true) String notes,
			@NotNull Integer version) {
	}

	record ReminderRequest(
			@Schema(nullable = true, description = "The day to follow up. Empty clears the reminder") LocalDate on,
			@Schema(nullable = true, description = "The time that day, in the User's timezone. Empty means 09:00. Needs a date") LocalTime time,
			@NotNull Integer version) {
	}

	record EditEntryRequest(
			@Size(max = MAX_NOTE) @Pattern(regexp = NO_NUL) @Schema(nullable = true, description = "New note text; only for a NOTE. Empty keeps it") String text,
			@Schema(nullable = true, description = "A new day, never a future one. Empty keeps it") LocalDate date,
			@NotNull Integer version) {
	}

	@PostMapping(value = "/{id}/timeline", consumes = JSON)
	@ResponseStatus(HttpStatus.CREATED)
	@ApiResponse(responseCode = "201", description = "The Application with the new timeline entry", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse addEntry(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody AddEntryRequest request) {
		return responses.respond(applications.addEntry(user.id(), id, request.type(), request.text(),
				request.date(), request.version()));
	}

	@PutMapping(value = "/{id}/timeline/{seq}", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "The Application with the entry changed", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse editEntry(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @PathVariable int seq, @Valid @RequestBody EditEntryRequest request) {
		return responses.respond(applications.editEntry(user.id(), id, seq, request.text(), request.date(),
				request.version()));
	}

	@DeleteMapping("/{id}/timeline/{seq}")
	@ApiResponse(responseCode = "200", description = "The Application without the entry", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST (a Stage entry cannot be deleted)", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse deleteEntry(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @PathVariable int seq, @RequestParam int version) {
		return responses.respond(applications.deleteEntry(user.id(), id, seq, version));
	}

	@PostMapping(value = "/{id}/interviews", consumes = JSON)
	@ResponseStatus(HttpStatus.CREATED)
	@ApiResponse(responseCode = "201", description = "The Application with the new interview on its timeline", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse addInterview(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody InterviewRequest request) {
		return responses.respond(applications.addInterview(user.id(), id, request.startsAt(), request.kind(),
				request.notes(), request.version()));
	}

	@PutMapping(value = "/{id}/interviews/{seq}", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "The Application with the interview changed. Remove an interview with the timeline entry delete", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse editInterview(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @PathVariable int seq, @Valid @RequestBody InterviewRequest request) {
		return responses.respond(applications.editInterview(user.id(), id, seq, request.startsAt(), request.kind(),
				request.notes(), request.version()));
	}

	@PutMapping(value = "/{id}/reminder", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "The Application with its reminder set, changed or cleared", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse setReminder(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody ReminderRequest request) {
		return responses.respond(applications.setReminder(user.id(), id, request.on(), request.time(),
				request.version()));
	}

}

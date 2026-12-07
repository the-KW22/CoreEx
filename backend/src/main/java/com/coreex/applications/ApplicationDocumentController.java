package com.coreex.applications;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.coreex.common.ErrorBody;
import com.coreex.identity.CurrentUserInterceptor;
import com.coreex.identity.User;

@RestController
@RequestMapping(value = "/api/applications", produces = MediaType.APPLICATION_JSON_VALUE)
// The OpenAPI tag comes from the class name; keep the one these endpoints have always had.
@Tag(name = "application-controller")
class ApplicationDocumentController {

	private static final String JSON = MediaType.APPLICATION_JSON_VALUE;

	private final ApplicationService applications;

	ApplicationDocumentController(ApplicationService applications) {
		this.applications = applications;
	}

	record AttachRequest(@NotNull UUID assetId, @NotNull ApplicationDocument.Label label) {
	}

	record DocumentResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) UUID assetId,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String title,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) ApplicationDocument.Label label,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) long sizeBytes,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) Instant attachedAt) {

		static DocumentResponse of(ApplicationDocument d) {
			return new DocumentResponse(d.assetId(), d.title(), d.label(), d.sizeBytes(), d.attachedAt());
		}

	}

	record DocumentList(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) List<DocumentResponse> items) {
	}

	@GetMapping("/{id}/documents")
	@ApiResponse(responseCode = "200", description = "The PDFs sent for the Application, oldest first", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = DocumentList.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (also for another User's Application)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	DocumentList documents(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id) {
		return new DocumentList(applications.documents(user.id(), id).stream().map(DocumentResponse::of).toList());
	}

	@PostMapping(value = "/{id}/documents", consumes = JSON)
	@ResponseStatus(HttpStatus.CREATED)
	@ApiResponse(responseCode = "201", description = "Attached; an Asset attached again has its label changed")
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST (not a PDF, or not a label)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (the Application or the Asset, also another User's)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	void attach(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody AttachRequest request) {
		applications.attach(user.id(), id, request.assetId(), request.label());
	}

	@DeleteMapping("/{id}/documents/{assetId}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	@ApiResponse(responseCode = "204", description = "Detached; the Asset stays")
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	void detach(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @PathVariable UUID assetId) {
		applications.detach(user.id(), id, assetId);
	}

}

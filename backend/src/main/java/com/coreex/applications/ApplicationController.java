package com.coreex.applications;

import java.time.LocalDate;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import com.coreex.applications.Application.CloseReason;
import com.coreex.applications.Application.Stage;
import com.coreex.applications.ApplicationResponses.ApplicationResponse;
import com.coreex.applications.posting.PostingFetcher;
import com.coreex.applications.posting.PostingFiller;
import com.coreex.applications.posting.PostingParser;
import com.coreex.career.CareerService;
import com.coreex.common.ErrorBody;
import com.coreex.identity.CurrentUserInterceptor;
import com.coreex.identity.User;
import com.coreex.tags.TagColour;
import com.coreex.tags.TagService;

@RestController
@RequestMapping(value = "/api/applications", produces = MediaType.APPLICATION_JSON_VALUE)
class ApplicationController {

	private static final String JSON = MediaType.APPLICATION_JSON_VALUE;

	private static final int MAX_PAGE_SIZE = 100;

	private static final int MAX_NAME = 90;

	private static final int MAX_TITLE = 200;

	private static final int MAX_LOCATION = 200;

	private static final int MAX_URL = 2000;

	private static final int MAX_POSTING = 100_000;

	static final int MAX_NOTE = 5000;

	// Postgres cannot store a NUL character in text.
	static final String NO_NUL = "[^\u0000]*";

	// Only a web address (or nothing), so the page can show it as a link without running anything.
	private static final String WEB_URL = "(?i)(https?://\\S*)?";

	record CreateApplicationRequest(@NotBlank @Size(max = MAX_NAME) @Pattern(regexp = NO_NUL) String company,
			@NotBlank @Size(max = MAX_NAME) @Pattern(regexp = NO_NUL) String role,
			@Size(max = MAX_LOCATION) @Pattern(regexp = NO_NUL) String location,
			@Size(max = MAX_URL) @Pattern(regexp = WEB_URL) String postingUrl,
			@Size(max = MAX_POSTING) @Pattern(regexp = NO_NUL) String postingText) {
	}

	/** Carries the version the client last saw; a newer stored version means 409 VERSION_CONFLICT. */
	record SaveApplicationRequest(
			@NotBlank @Size(max = MAX_TITLE) @Pattern(regexp = NO_NUL) @Schema(description = "The title as shown. Sending it back unchanged keeps the automatic Role at Company title; a different one renames the Application for good") String title,
			@NotBlank @Size(max = MAX_NAME) @Pattern(regexp = NO_NUL) String company,
			@NotBlank @Size(max = MAX_NAME) @Pattern(regexp = NO_NUL) String role,
			@NotNull @Size(max = MAX_LOCATION) @Pattern(regexp = NO_NUL) String location,
			@NotNull @Size(max = MAX_URL) @Pattern(regexp = WEB_URL) String postingUrl,
			@NotNull @Size(max = MAX_POSTING) @Pattern(regexp = NO_NUL) String postingText,
			@NotNull Integer version) {
	}

	record MoveStageRequest(@NotNull Stage stage,
			@Schema(nullable = true, description = "Required for Closed, refused for every other Stage") CloseReason closeReason,
			@Schema(nullable = true, description = "The day it happened, never a future one. Empty means today") LocalDate date,
			@Schema(nullable = true, description = "The Stage the client saw. A move from any other Stage is a 409, but an edit that left the Stage alone does not refuse it") Stage fromStage,
			@Schema(nullable = true, description = "The version the client saw. Send this or fromStage") Integer version) {
	}

	record ReadLinkRequest(@NotBlank @Size(max = MAX_URL) String url) {
	}

	record ReadLinkResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String company,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String role,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String location,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The address the page was read from, after any redirects") String postingUrl,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String postingText,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "True when the page had JobPosting data; false when only its title and text were read") boolean structured) {
	}

	record DuplicatePostingResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String code,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String message,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The Application that already holds this posting") UUID existingId,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String existingTitle) {
	}

	record EarlierApplication(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) UUID id,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String title) {
	}

	record EarlierList(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) List<EarlierApplication> items) {
	}

	record FillRequest(@NotBlank @Size(max = 100_000) String text) {
	}

	record FillResponse(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String company,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String role,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String location,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The posting without the page around it") String postingText) {
	}

	record ApplicationTag(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) UUID id,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) String name,
			@Schema(nullable = true) TagColour colour) {
	}

	record ApplicationPage(@Schema(requiredMode = Schema.RequiredMode.REQUIRED) List<ApplicationResponse> items,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED) long total,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The Tags of each listed Application, by its id; one without Tags is left out") Map<UUID, List<ApplicationTag>> tags,
			@Schema(requiredMode = Schema.RequiredMode.REQUIRED, description = "The latest Fit match score (an estimate, 0 to 100) of each listed Application that has one, by its id") Map<UUID, Integer> matchScores) {
	}

	private final ApplicationService applications;

	private final ApplicationResponses responses;

	private final TagService tags;

	private final PostingFetcher postings;

	private final PostingFiller filler;

	private final CareerService career;

	ApplicationController(ApplicationService applications, ApplicationResponses responses, TagService tags,
			PostingFetcher postings, PostingFiller filler, CareerService career) {
		this.applications = applications;
		this.responses = responses;
		this.tags = tags;
		this.postings = postings;
		this.filler = filler;
		this.career = career;
	}

	@PostMapping(consumes = JSON)
	@ResponseStatus(HttpStatus.CREATED)
	@ApiResponse(responseCode = "201", description = "The new Application, in Saved", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code DUPLICATE_POSTING: another Application holds this posting link; existingId says which", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = DuplicatePostingResponse.class)))
	ApplicationResponse create(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@Valid @RequestBody CreateApplicationRequest request) {
		return responses.respond(applications.create(user.id(), request.company(), request.role(),
				orEmpty(request.location()), orEmpty(request.postingUrl()), orEmpty(request.postingText())));
	}

	@ExceptionHandler(DuplicatePostingException.class)
	@ResponseStatus(HttpStatus.CONFLICT)
	DuplicatePostingResponse duplicate(DuplicatePostingException e) {
		return new DuplicatePostingResponse(e.code(), e.getMessage(), e.existingId(), e.existingTitle());
	}

	/** Applications at this company that never answered: "you applied here before and heard nothing". */
	@GetMapping("/applied-before")
	@ApiResponse(responseCode = "200", description = "The User's Applications at this company that were closed with no response, now or earlier",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = EarlierList.class)))
	EarlierList appliedBefore(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@RequestParam(defaultValue = "") String company,
			@Parameter(description = "Leave this Application out, when asking about its own company") @RequestParam(required = false) UUID excludeId) {
		return new EarlierList(applications.neverAnswered(user.id(), company, excludeId).stream()
				.map(f -> new EarlierApplication(f.id(), f.title())).toList());
	}

	/**
	 * Reads a posting from a link and says what it found; nothing is stored. The fields are for the User to review
	 * before saving.
	 * shortcut: no limit on how often a User may ask; add one before opening CoreEx beyond a few Users.
	 */
	@PostMapping(value = "/read-link", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "What the page said: company, role, location, the posting",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ReadLinkResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST: not a web address, not a public address, too large, too slow, not a web page, or it could not be read",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	ReadLinkResponse readLink(@Valid @RequestBody ReadLinkRequest request) {
		var page = postings.fetch(request.url());
		var read = PostingParser.parse(page.html());
		var url = page.url().contains("#") ? page.url().substring(0, page.url().indexOf('#')) : page.url();
		return new ReadLinkResponse(read.company(), read.role(), read.location(),
				url.length() <= MAX_URL ? url : "", read.text(), read.structured());
	}

	/**
	 * Fills in company, role, location and a cleaned posting from the posting's text with the model, on the Shared key
	 * and the Daily AI budget. Nothing is stored; the User reviews the fields before saving.
	 */
	@PostMapping(value = "/fill-with-ai", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "What the model made of the posting", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = FillResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST: no posting, or too long", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "429", description = "Code AI_BUDGET_SPENT: today's AI budget is used up, or AI_BUSY: two AI actions are already running", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "502", description = "Code AI_UNAVAILABLE or AI_BAD_ANSWER", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "503", description = "Code AI_OFF: no Shared key is set", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	FillResponse fillWithAi(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@Valid @RequestBody FillRequest request) {
		var fields = filler.fill(user.id(), request.text());
		return new FillResponse(fields.company(), fields.role(), fields.location(), fields.posting());
	}

	/** The signed-in User's live Applications, grouped by Stage and sorted by Next step within each. */
	@GetMapping
	@ApiResponse(responseCode = "200", description = "A page of Applications, grouped by Stage and sorted by Next step within each", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ApplicationPage.class)))
	ApplicationPage list(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@RequestParam(defaultValue = "0") int page, @RequestParam(defaultValue = "50") int size,
			@Parameter(description = "Only Applications whose Next step is due now") @RequestParam(defaultValue = "false") boolean needsYou) {
		var safeSize = Math.min(MAX_PAGE_SIZE, Math.max(1, size));
		var listed = applications.list(user.id(), Math.max(0, page), safeSize, needsYou, responses.zone());
		var tagged = tags.forItems(user.id(), listed.items().stream().map(Application::id).toList());
		var chips = new LinkedHashMap<UUID, List<ApplicationTag>>();
		tagged.forEach((id, list) -> chips.put(id, list.stream().map(t -> new ApplicationTag(t.id(), t.name(), t.colour())).toList()));
		return new ApplicationPage(listed.items().stream().map(responses::respond).toList(), listed.total(), chips,
				career.matchScores(user.id(), listed.items().stream().map(Application::id).toList()));
	}

	@GetMapping("/{id}")
	@ApiResponse(responseCode = "200", description = "The Application", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (also for another User's Application)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse get(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id) {
		return responses.respond(applications.get(user.id(), id));
	}

	@PutMapping(value = "/{id}", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "The saved Application, with its new version", content = @Content(
			mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (also for another User's Application)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse save(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody SaveApplicationRequest request) {
		return responses.respond(applications.save(user.id(), id, request.title(), request.company(),
				request.role(), request.location(), request.postingUrl(), request.postingText(), request.version()));
	}

	@PostMapping(value = "/{id}/stage", consumes = JSON)
	@ApiResponse(responseCode = "200", description = "The Application in its new Stage, with the timeline entry added",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ApplicationResponse.class)))
	@ApiResponse(responseCode = "400", description = "Code INVALID_REQUEST", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (also for another User's Application)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	@ApiResponse(responseCode = "409", description = "Code VERSION_CONFLICT", content = @Content(mediaType = JSON,
			schema = @Schema(implementation = ErrorBody.class)))
	ApplicationResponse moveStage(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id, @Valid @RequestBody MoveStageRequest request) {
		return responses.respond(applications.moveStage(user.id(), id, request.stage(), request.closeReason(),
				request.date(), request.fromStage(), request.version()));
	}

	/** Moves the Application to the Trash, where Restore brings it back with its timeline unchanged. */
	@DeleteMapping("/{id}")
	@ResponseStatus(HttpStatus.NO_CONTENT)
	@ApiResponse(responseCode = "204", description = "Moved to the Trash")
	@ApiResponse(responseCode = "404", description = "Code NOT_FOUND (also for another User's Application)",
			content = @Content(mediaType = JSON, schema = @Schema(implementation = ErrorBody.class)))
	void trash(@Parameter(hidden = true) @RequestAttribute(CurrentUserInterceptor.ATTRIBUTE) User user,
			@PathVariable UUID id) {
		applications.trash(user.id(), id);
	}

	private static String orEmpty(String text) {
		return text == null ? "" : text;
	}

}

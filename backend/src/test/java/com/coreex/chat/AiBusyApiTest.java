package com.coreex.chat;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.test.context.TestPropertySource;

import com.coreex.ApiTest;
import com.coreex.TestJwts;
import com.coreex.TestModel;

/** A User runs at most two AI actions at once on the Shared key, Chat replies and the rest counted together (#434). */
@TestPropertySource(properties = { "coreex.ai.provider=fake",
		"coreex.ai.key-secret=test-secret-for-the-vault-0123456789" })
class AiBusyApiTest extends ApiTest {

	private static final String FILL = "{\"text\":\"Engineer at Acme\"}";

	@LocalServerPort
	int serverPort;

	@Autowired
	JdbcClient jdbc;

	@Autowired
	TestModel model;

	private String token;

	@BeforeEach
	void clean() {
		jdbc.sql("delete from users").update();
		model.clear();
		var id = UUID.randomUUID();
		jdbc.sql("insert into users (id, email, role) values (:id, 'a@example.com', 'USER')").param("id", id).update();
		token = TestJwts.tokenFor(id, "a@example.com");
	}

	@Test
	void aThirdActionIsRefusedUntilOneEnds() throws Exception {
		model.script(TestModel.text("one"), TestModel.text("two"), TestModel.text("three"));
		var firstGate = model.gateNextText();
		var first = say(newChat());
		assertThat(firstGate.awaitEntered()).isTrue();
		var secondGate = model.gateNextText();
		var second = say(newChat());
		assertThat(secondGate.awaitEntered()).isTrue();

		var third = newChat();
		var reply = say(third).get(10, TimeUnit.SECONDS);
		var fill = post("/api/applications/fill-with-ai", token, FILL);

		assertThat(reply.statusCode()).isEqualTo(429);
		assertThat(reply.body()).contains("\"code\":\"AI_BUSY\"");
		assertThat(fill.statusCode()).isEqualTo(429);
		assertThat(fill.body()).contains("\"code\":\"AI_BUSY\"");
		assertThat(model.asked()).isEmpty();
		assertThat(model.conversed()).hasSize(2);

		firstGate.release();
		secondGate.release();
		first.get(10, TimeUnit.SECONDS);
		second.get(10, TimeUnit.SECONDS);
		assertThat(say(third).get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(200);
	}

	@Test
	void aFailedActionFreesItsSlot() throws Exception {
		model.setDown(true);
		for (var i = 0; i < 3; i++) {
			assertThat(post("/api/applications/fill-with-ai", token, FILL).statusCode()).isEqualTo(502);
		}
	}

	@Test
	void anOwnKeyIsNotLimited() throws Exception {
		assertThat(put("/api/ai/key", token, "{\"provider\":\"anthropic\",\"key\":\"sk-ant-test-1111\"}").statusCode())
				.isEqualTo(200);
		model.script(TestModel.text("one"), TestModel.text("two"), TestModel.text("three"));
		var firstGate = model.gateNextText();
		var first = say(newChat());
		assertThat(firstGate.awaitEntered()).isTrue();
		var secondGate = model.gateNextText();
		var second = say(newChat());
		assertThat(secondGate.awaitEntered()).isTrue();

		assertThat(say(newChat()).get(10, TimeUnit.SECONDS).statusCode()).isEqualTo(200);

		firstGate.release();
		secondGate.release();
		first.get(10, TimeUnit.SECONDS);
		second.get(10, TimeUnit.SECONDS);
	}

	private String newChat() throws Exception {
		return post("/api/chats", token, null).body().replaceAll(".*\"id\":\"([^\"]+)\".*", "$1");
	}

	private CompletableFuture<HttpResponse<String>> say(String chat) {
		var request = HttpRequest.newBuilder(URI.create("http://localhost:" + serverPort + "/api/chats/" + chat + "/messages"))
				.header("Authorization", "Bearer " + token).header("Content-Type", "application/json")
				.POST(HttpRequest.BodyPublishers.ofString("{\"text\":\"Hi\"}")).build();
		return HttpClient.newHttpClient().sendAsync(request, HttpResponse.BodyHandlers.ofString());
	}

}

package com.coreex.chat;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;

import com.coreex.ai.DataMarkers;
import com.coreex.ai.Model;
import com.coreex.ai.Model.ContentBlock;
import com.coreex.identity.User;

/** Turns a Chat's stored messages into what the model receives. */
final class ChatHistory {

	/** Files attached to one model call, newest first: five files of 5 MB stay well under the provider's request limit. */
	private static final int MAX_ATTACHED = 3;

	private static final String GONE = "The file is no longer available.";

	private static final String EARLIER = "The file was read earlier and is not attached again. Read it again if you need it.";

	private ChatHistory() {
	}

	/**
	 * The stored messages as the model receives them. A tool result is wrapped as data under its tool's name. A User's text
	 * is followed by the pieces quoted for it. A tool block is left out when the reply no longer offers its tool, since the
	 * provider wants every tool call it sees to be offered. A message with nothing left in it is skipped.
	 */
	static List<Model.Message> of(List<ChatMessage> rows, ToolAccess access, ChatAssets assets, User owner) {
		var toolNames = new HashMap<String, String>();
		var useRow = new HashMap<String, Integer>();
		var resultRow = new HashMap<String, Integer>();
		for (var i = 0; i < rows.size(); i++) {
			for (var block : rows.get(i).blocks()) {
				if (block instanceof ContentBlock.ToolUse use) {
					toolNames.put(use.id(), use.name());
					useRow.putIfAbsent(use.id(), i);
				}
				else if (block instanceof ContentBlock.ToolResult result) {
					resultRow.putIfAbsent(result.toolUseId(), i);
				}
			}
		}
		// Only the newest few files are sent again with the history; older reads keep their words, not their bytes.
		var read = new ArrayList<String>();
		for (var row : rows) {
			for (var block : row.blocks()) {
				if (block instanceof ContentBlock.ToolResult result && result.assetId() != null) {
					read.add(result.toolUseId());
				}
			}
		}
		var attached = Set.copyOf(read.subList(Math.max(0, read.size() - MAX_ATTACHED), read.size()));
		var messages = new ArrayList<Model.Message>();
		for (var i = 0; i < rows.size(); i++) {
			var row = rows.get(i);
			var blocks = new ArrayList<ContentBlock>();
			for (var block : row.blocks()) {
				if (block instanceof ContentBlock.ToolUse || block instanceof ContentBlock.ToolResult) {
					if (!paired(block, i, useRow, resultRow) || !access.offers(toolName(block, toolNames))) {
						continue;
					}
					if (block instanceof ContentBlock.ToolResult result && result.assetId() != null) {
						// shortcut: the file is read again for every model call of the reply; upgrade by keeping the bytes for the reply's life.
						var file = attached.contains(result.toolUseId()) ? assets.reload(owner, result.assetId()) : Optional.<ChatAssets.File>empty();
						blocks.add(file.isEmpty() ? new ContentBlock.ToolResult(result.toolUseId(), attached.contains(result.toolUseId()) ? GONE : EARLIER, result.isError(), result.assetId(),
								result.mediaType(), null)
								: new ContentBlock.ToolResult(result.toolUseId(), DataMarkers.data(ChatTools.READ_ASSET, result.content()),
										result.isError(), result.assetId(), file.get().mediaType(), file.get().data()));
						continue;
					}
					if (block instanceof ContentBlock.ToolResult result) {
						var tool = toolNames.getOrDefault(result.toolUseId(), "unknown");
						// The User's own answer to a question is theirs, not data from a tool.
						var content = ChatTools.ASK.equals(tool) ? result.content() : DataMarkers.data(tool, result.content());
						blocks.add(new ContentBlock.ToolResult(result.toolUseId(), content, result.isError()));
						continue;
					}
				}
				blocks.add(block);
			}
			if (row.role() == Model.Role.USER && !row.quotes().isEmpty()) {
				blocks.add(new ContentBlock.Text(quoted(row.quotes())));
			}
			if (!blocks.isEmpty()) {
				messages.add(new Model.Message(row.role(), List.copyOf(blocks)));
			}
		}
		return messages;
	}

	/**
	 * A tool call needs its result in a later row and a result needs its call in an earlier one. A broken pair (a crash
	 * between the two writes, or a call cut short) is left out, so the provider never sees an unanswered call.
	 */
	private static boolean paired(ContentBlock block, int row, Map<String, Integer> useRow, Map<String, Integer> resultRow) {
		return switch (block) {
			case ContentBlock.ToolUse use -> resultRow.getOrDefault(use.id(), -1) > row;
			case ContentBlock.ToolResult result -> useRow.getOrDefault(result.toolUseId(), Integer.MAX_VALUE) < row;
			default -> true;
		};
	}

	/** The tool a tool call or its result belongs to; empty for any other block. */
	private static String toolName(ContentBlock block, Map<String, String> toolNames) {
		return switch (block) {
			case ContentBlock.ToolUse use -> use.name();
			case ContentBlock.ToolResult result -> toolNames.getOrDefault(result.toolUseId(), "");
			default -> "";
		};
	}

	/** The pieces quoted for a message, each in its own note marker. */
	private static String quoted(List<Quote> quotes) {
		return quotes.stream().map(q -> DataMarkers.note(q.id(), q.title(), q.headingPath() == null ? "" : q.headingPath(), q.text()))
				.reduce((a, b) -> a + "\n\n" + b).orElse("");
	}

}

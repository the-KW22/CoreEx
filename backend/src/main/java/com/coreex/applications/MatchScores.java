package com.coreex.applications;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Implemented by career, so that applications does not depend on it. */
public interface MatchScores {

	Map<UUID, Integer> matchScores(UUID owner, List<UUID> applicationIds);
}

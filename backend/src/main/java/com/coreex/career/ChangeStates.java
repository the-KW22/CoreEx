package com.coreex.career;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.coreex.career.CareerResults.State;

/** Implemented by email, so that the shared code does not depend on it. */
public interface ChangeStates {

	Map<UUID, Map<Integer, State>> states(UUID owner, List<UUID> resultIds);
}

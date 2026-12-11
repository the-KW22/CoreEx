package com.coreex.applications;

import java.util.UUID;

/** Implemented by resumes, so that applications does not depend on it. */
public interface SentDocuments {

	/** Called after a successful Applied transition inside its transaction. */
	void snapshot(UUID owner, UUID applicationId);
}

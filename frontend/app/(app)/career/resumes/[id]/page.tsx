import { notFound } from "next/navigation";

import { getApi } from "@/lib/api/server";

import { FolderPicker } from "@/components/items/folder-picker";
import { TagEditor } from "@/components/items/tag-editor";
import { ItemBacklinks } from "@/components/items/item-sections";

import { RecordOpen } from "@/components/items/record-open";
import { ResumeEditor } from "./resume-editor";
import { DocumentApplications } from "../../document-applications";

// The Resume editor (docs/DESIGN.md section 3.4). Write mode now; Design and Check come with their own tickets.
export default async function ResumePage({ params }: PageProps<"/career/resumes/[id]">) {
  const { id } = await params;
  const api = await getApi();
  const [result, list, itemTags, allTags, linked] = await Promise.all([
    api.GET("/api/resumes/{id}", { params: { path: { id } } }).catch(() => null),
    api.GET("/api/folders").catch(() => null),
    api.GET("/api/items/{id}/tags", { params: { path: { id } } }).catch(() => null),
    api.GET("/api/tags").catch(() => null),
    api.GET("/api/items/{id}/linked-applications", { params: { path: { id } } }).catch(() => null),
  ]);

  if (!result) {
    return <p role="alert">Cannot reach the CoreEx API. Is the backend running?</p>;
  }
  // Another User's Resume is a 404 too, and an id that is not a UUID is a 400.
  if (result.response.status === 404 || result.response.status === 400) notFound();
  const resume = result.data;
  if (!resume) {
    return <p role="alert">Could not load the Resume. Try again.</p>;
  }

  return (
    <>
      <RecordOpen id={resume.id} />
      <ResumeEditor
        key={resume.id}
        id={resume.id}
        initial={{ title: resume.title, document: resume.document, version: resume.version, locked: resume.locked, kind: resume.kind }}
        backlinks={<ItemBacklinks itemId={resume.id} />}
        organise={
          <>
            <FolderPicker itemId={resume.id} folderId={resume.folderId} folders={list?.data?.items ?? []} />
            {resume.kind === "CV" ? null : linked?.data ? <DocumentApplications id={resume.id} kind="RESUME" initial={linked.data} /> : <p role="alert">Could not load linked Applications.</p>}
            {itemTags?.data ? (
              <TagEditor itemId={resume.id} tags={itemTags.data.items} allTags={allTags?.data?.items ?? []} />
            ) : (
              <p role="alert" className="text-sm">
                Could not load the Tags.
              </p>
            )}
          </>
        }
      />
    </>
  );
}

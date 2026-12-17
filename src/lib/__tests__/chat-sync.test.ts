import { describe, expect, it } from "vitest";
import { mergeMessageChanges } from "@/lib/chat-sync";
const message = (id: string, sequence: number, content = id) => ({
  id,
  sequence,
  content,
  createdAt: new Date("2026-01-01"),
  sender: { username: "Sam" },
  replyTo: null as {
    id: string;
    content: string;
    sender: { username: string };
  } | null,
});
describe("message delta merging", () => {
  it("updates loaded history and reply previews without inserting unloaded old edits", () => {
    const reply = {
      ...message("reply", 10),
      replyTo: {
        id: "ancient",
        content: "original",
        sender: { username: "Sam" },
      },
    };
    const result = mergeMessageChanges(
      [message("loaded", 5), reply],
      [
        message("ancient", 1, "changed"),
        message("loaded", 5, "edited"),
        message("new", 11),
      ],
      ["new"],
      [],
    );
    expect(result.map((row) => row.id)).toEqual(["loaded", "reply", "new"]);
    expect(result[0].content).toBe("edited");
    expect(result[1].replyTo?.content).toBe("changed");
  });
  it("removes hard-deleted messages and their reply previews and deduplicates replay", () => {
    const reply = {
      ...message("reply", 2),
      replyTo: { id: "old", content: "old", sender: { username: "Sam" } },
    };
    const merged = mergeMessageChanges(
      [message("old", 1), reply],
      [message("new", 3)],
      ["new"],
      ["old"],
    );
    expect(merged.map((row) => row.id)).toEqual(["reply", "new"]);
    expect(merged[0].replyTo).toBeNull();
    expect(
      mergeMessageChanges(merged, [message("new", 3)], ["new"], []),
    ).toEqual(merged);
  });
});

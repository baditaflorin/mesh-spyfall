import { describe, expect, it } from "vitest";
import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { createMockRoom, linkMockRooms } from "@baditaflorin/mesh-common/testing";
import type { YRoom } from "@baditaflorin/mesh-common";
import { Feature } from "../../src/Feature";
import { config } from "../../src/config";

/** Phones in one room, every update relayed to all the others. */
function phones(ids: string[]) {
  const rooms = ids.map((peerId) => createMockRoom({ peerId }));
  const links = rooms.flatMap((a, i) => rooms.slice(i + 1).map((b) => linkMockRooms(a, b)));
  const views = rooms.map((room) => render(<Feature room={room} config={config} />).container);
  return { rooms, views, unlink: () => links.forEach((off) => off()) };
}

/** The current round's commit or reveal map, found by name. */
function roundMap(room: YRoom, kind: "commits" | "reveals") {
  const names = [...room.doc.share.keys()].filter((n) => n.endsWith(`:${kind}`));
  const maps = names.map((n) => room.doc.getMap<unknown>(n)).filter((m) => m.size > 0);
  return maps[maps.length - 1];
}

/** What a cheating phone can do without knowing any salt: claim another's entry. */
function copyEntry(room: YRoom, kind: "commits" | "reveals", from: string, to: string) {
  const map = roundMap(room, kind)!;
  const slot = [...map.keys()].find((k) => k.endsWith(`:${from}`))!;
  act(() => void map.set(slot.replace(/[^:]+$/, to), map.get(slot)));
}

const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 150)));

const card = (view: HTMLElement) => view.querySelector(".spy-role");
const deal = (view: HTMLElement) =>
  fireEvent.click(within(view).getByRole("button", { name: "deal roles" }));

/** Two honest phones, plus a player entry the cheater controls. */
function withCheater() {
  const table = phones(["a", "b"]);
  const room = table.rooms[0]!;
  act(() => void room.doc.getMap("players").set("cheat", { id: "cheat", name: "cheat" }));
  deal(table.views[0]!);
  return { room, views: table.views };
}

describe("a fair deal", () => {
  it("picks one spy and shows everyone else the same location", async () => {
    const { views } = phones(["a", "b", "c"]);
    deal(views[0]!);
    await waitFor(() => views.forEach((v) => expect(card(v)).toBeTruthy()));
    const spies = views.filter((v) => card(v)!.classList.contains("spy-role-spy"));
    expect(spies).toHaveLength(1);
    const locations = views
      .filter((v) => !spies.includes(v))
      .map((v) => v.querySelector(".spy-role-big")!.textContent);
    expect(new Set(locations).size).toBe(1);
  });

  it("reveals no salt until every listed phone has committed", async () => {
    const { room, views } = withCheater();
    await waitFor(() => expect(roundMap(room, "commits")?.size).toBe(2));
    await settle();
    expect(roundMap(room, "reveals")).toBeUndefined();
    views.forEach((v) => expect(card(v)).toBeNull());
  });

  it("does not accept a commitment and salt copied from another phone", async () => {
    const { room, views } = withCheater();
    await waitFor(() => expect(roundMap(room, "commits")?.size).toBe(2));
    copyEntry(room, "commits", "a", "cheat");
    await waitFor(() => expect(roundMap(room, "reveals")?.size).toBe(2));
    copyEntry(room, "reveals", "a", "cheat");
    await settle();
    views.forEach((v) => expect(card(v)).toBeNull());
  });

  it("shows no role to a phone that was left out of the deal", async () => {
    const { rooms, views } = phones(["a"]);
    act(
      () =>
        void rooms[0]!.doc
          .getMap("phase")
          .set("current", { phase: "deal", players: ["x", "y", "z"] }),
    );
    await settle();
    expect(card(views[0]!)).toBeNull();
    expect(within(views[0]!).getByText(/dealt without you/)).toBeInTheDocument();
  });
});

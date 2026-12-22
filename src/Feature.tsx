import { useEffect, useState } from "react";
import {
  useFairRng,
  usePerPeerValue,
  type MeshConfig,
  type YRoom,
} from "@baditaflorin/mesh-common";

type Props = { room: YRoom | null; config: MeshConfig };

type Player = { id: string; name: string };
/** A deal lists who is in it, fixed when "deal roles" is pressed. */
type Phase = { phase: "lobby" } | { phase: "deal"; players: string[] };

const NAME_KEY = (prefix: string) => `${prefix}:displayName`;

const LOCATIONS = [
  "Beach",
  "Casino",
  "Cathedral",
  "Cruise ship",
  "Hospital",
  "Library",
  "Movie studio",
  "Museum",
  "Pirate ship",
  "Polar station",
  "School",
  "Space station",
  "Submarine",
  "Theater",
  "Train",
];

/** Who the current deal is for, or null in the lobby. Anyone can write the doc, so check the shape. */
function dealtPlayers(value: unknown): string[] | null {
  const deal = value as { phase?: unknown; players?: unknown } | undefined;
  if (deal?.phase !== "deal" || !Array.isArray(deal.players)) return null;
  return deal.players.filter((id): id is string => typeof id === "string");
}

export function Feature({ room, config }: Props) {
  if (!room) {
    return (
      <div className="spy-screen">
        <h1>spyfall</h1>
        <p className="spy-status">Connecting…</p>
      </div>
    );
  }
  return <Body room={room} config={config} />;
}

function Body({ room, config }: { room: YRoom; config: MeshConfig }) {
  const [name, setName] = useState(
    () => localStorage.getItem(NAME_KEY(config.storagePrefix)) ?? "",
  );
  const [, rerender] = useState(0);

  const playersMap = usePerPeerValue<Player>(room, "players", { id: "", name: "" });

  useEffect(() => {
    if (name) localStorage.setItem(NAME_KEY(config.storagePrefix), name);
  }, [name, config.storagePrefix]);

  useEffect(() => {
    const yPhase = room.doc.getMap<Phase>("phase");
    const onChange = () => rerender((n) => n + 1);
    yPhase.observe(onChange);
    return () => {
      yPhase.unobserve(onChange);
    };
  }, [room]);

  useEffect(() => {
    const myName = name.trim() || `peer-${room.peerId.slice(0, 4)}`;
    playersMap.setMy({ id: room.peerId, name: myName });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room, name]);

  const yPhase = room.doc.getMap<Phase>("phase");
  const dealt = dealtPlayers(yPhase.get("current"));
  const players: Player[] = playersMap.entries
    .map(([, p]) => p)
    .filter((p) => p && p.id)
    .sort((a, b) => a.id.localeCompare(b.id));

  const rng = useFairRng(room, "spyfall", { peerIds: dealt ?? [], minContributors: 3 });
  // A phone left out of the deal had no say in it, so it shows no role.
  const inDeal = dealt?.includes(room.peerId) ?? false;
  // One pick over every (location, spy) pair keeps the two independent.
  const ids = [...new Set(dealt)].sort();
  const card = inDeal
    ? rng.pick(LOCATIONS.flatMap((location) => ids.map((spy) => ({ location, spy }))))
    : null;
  const myRole = card ? (card.spy === room.peerId ? "spy" : "civilian") : null;
  const phase = dealt === null ? "lobby" : !inDeal ? "sitting out" : card ? "play" : "dealing";

  const deal = () => {
    room.doc.transact(() => {
      rng.rerollRound(); // every phone draws a fresh salt
      yPhase.set("current", { phase: "deal", players: players.map((p) => p.id) });
    });
  };

  const restart = () => yPhase.set("current", { phase: "lobby" });

  return (
    <div className={`spy-screen spy-phase-${phase.replace(" ", "-")}`}>
      <header className="spy-header">
        <h1>spyfall</h1>
        <input
          className="spy-name"
          placeholder="your name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={24}
        />
        <p className="spy-status">
          phase: <strong>{phase}</strong> · {players.length} player{players.length === 1 ? "" : "s"}
        </p>
      </header>

      <ul className="spy-players">
        {players.map((p) => (
          <li key={p.id} className={p.id === room.peerId ? "is-me" : ""}>
            {p.name}
            {p.id === room.peerId ? " (you)" : ""}
          </li>
        ))}
      </ul>

      {phase === "lobby" && (
        <button type="button" disabled={players.length < 3} className="spy-deal" onClick={deal}>
          {players.length < 3 ? `need 3+ players (you have ${players.length})` : "deal roles"}
        </button>
      )}

      {phase === "dealing" && (
        <div className="spy-card">
          <p>everyone is committing a secret seed…</p>
          <p className="spy-help">waiting for all {ids.length} phones in this deal</p>
        </div>
      )}

      {phase === "sitting out" && (
        <div className="spy-card">
          <p>this round was dealt without you</p>
          <button type="button" className="spy-restart" onClick={restart}>
            new round
          </button>
        </div>
      )}

      {phase === "play" && myRole && (
        <div className={`spy-card spy-role spy-role-${myRole}`}>
          {myRole === "spy" ? (
            <>
              <p className="spy-role-tag">YOU ARE</p>
              <p className="spy-role-big">🕵 THE SPY</p>
              <p className="spy-help">
                You don&apos;t know the location. Listen carefully and ask questions that won&apos;t
                give you away.
              </p>
            </>
          ) : (
            <>
              <p className="spy-role-tag">LOCATION</p>
              <p className="spy-role-big">{card?.location}</p>
              <p className="spy-help">
                One of you is the spy. Ask each other questions — figure out who&apos;s bluffing.
              </p>
            </>
          )}
          <button type="button" className="spy-restart" onClick={restart}>
            new round
          </button>
        </div>
      )}
    </div>
  );
}

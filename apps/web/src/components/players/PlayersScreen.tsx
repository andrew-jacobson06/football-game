import { useEffect, useState } from "react";
import { getPlayers } from "../../api/client";
import { PlayerTraitEditor } from "./PlayerTraitEditor";
import { PlayerCard } from "./PlayerCard";
import { PlayerList } from "./PlayerList";
import type { Player } from "./types";

type PlayersScreenProps = {
  onBack?: () => void;
};

export function PlayersScreen({ onBack }: PlayersScreenProps) {
  const [tab, setTab] = useState("browse");
  const [dirty, setDirty] = useState(false);
  const [revision, setRevision] = useState(0);
  const [players, setPlayers] = useState<Player[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<Player | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadPlayers() {
      try {
        setError(null);
        const result = await getPlayers();
        setPlayers(result.players);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Unable to load players");
      } finally {
        setIsLoading(false);
      }
    }

    loadPlayers();
  }, [revision]);

  if (selectedPlayer) {
    return (
      <PlayerCard
        player={selectedPlayer}
        onBack={() => setSelectedPlayer(null)}
      />
    );
  }

  return (
    <>
      <div className="players-view-tabs" role="tablist" aria-label="Players views">
        <button role="tab" aria-selected={tab === "browse"} disabled={dirty} onClick={() => setTab("browse")}>Players</button>
        <button role="tab" aria-selected={tab === "edit"} onClick={() => setTab("edit")}>Edit Traits</button>
        {tab === "edit" && <button type="button" disabled={dirty} onClick={onBack}>← Back</button>}
      </div>
      {tab === "edit" ? <PlayerTraitEditor onDirtyChange={setDirty} onSaved={() => setRevision(value => value + 1)} /> : <>
      {isLoading && <p className="players-message">Loading players...</p>}
      {error && (
        <p className="players-message players-message--error">{error}</p>
      )}
      {!isLoading && !error && (
        <PlayerList
          players={players}
          onSelectPlayer={setSelectedPlayer}
          onBack={onBack}
        />
      )}
      </>}
    </>
  );
}

import { PlayerSkillBars } from "./PlayerSkillBars.tsx";
import type { Player } from "./types";
import { Stars } from "./Stars";
import { PlayerImage } from "./PlayerImage";

const FALLBACK_PLAYER_IMAGE =
  "https://andrew-jacobson06.github.io/public-audio/baby.png";

function numberValue(value: string | number | undefined, fallback = 0) {
  const result = Number(value);
  return Number.isFinite(result) ? result : fallback;
}

function firstNonEmpty(...values: Array<string | undefined>) {
  return values.find((value) => value && value.trim() !== "") ?? "";
}

function getPlayerImage(player: Player) {
  return (
    firstNonEmpty(player["Player Image from AI"], player.Image) ||
    FALLBACK_PLAYER_IMAGE
  );
}

type PlayerCardProps = {
  player: Player;
  onBack: () => void;
};

export function PlayerCard({ player, onBack }: PlayerCardProps) {
  const playerImage = getPlayerImage(player);

  return (
    <div id="playerCardView">
      <button
        id="playerCardBack"
        className="back-button"
        type="button"
        onClick={onBack}
      >
        ← Back
      </button>
      <div className="player-card-layout">
        <div id="playerImageContainer" className="player-image-container">
          <PlayerImage
            player={{ ...player, Image: playerImage }}
            alt={player.Name || "Player"}
            className="player-card-image"
            style={{
              transform: `translate(${numberValue(player.translateX)}px, ${numberValue(player.translateY)}px) scale(${numberValue(player.scale, 1)})`,
            }}
          />
        </div>
        <div id="playerDetails" className="player-details">
          <div>
            <strong>{player.Name}</strong>
          </div>
          <div>{player.Team}</div>
          <div>
            {player.Pos} / {player.DefPos}
          </div>
          <div>
            Off: <Stars value={player["Off Stars"]} />
          </div>
          <div>
            Def: <Stars value={player["Def Stars"]} />
          </div>
        </div>
        <PlayerSkillBars id="playerTraitBars" player={player} />
      </div>
    </div>
  );
}

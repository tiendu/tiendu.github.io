import { createGameAudio, type GameAudioOptions } from "./game-audio";

const channels = new Map<string, ReturnType<typeof createGameAudio>>();

export function mountGameSound(root: HTMLElement, game: string, options: GameAudioOptions = {}) {
  const audio = channels.get(game) ?? createGameAudio(`tiendu-${game}-sound`, options);
  channels.set(game, audio);
  const buttons = root.querySelectorAll<HTMLButtonElement>("[data-game-sound]");
  const render = () => {
    for (const button of buttons) {
      button.textContent = audio.isEnabled() ? "SOUND ON" : "SOUND OFF";
      button.setAttribute("aria-pressed", String(audio.isEnabled()));
    }
  };
  window.addEventListener(`arcade-sound-${game}`, render);
  for (const button of buttons) button.disabled = false;
  render();
  root.addEventListener("pointerdown", () => audio.unlock(), true);
  root.addEventListener("keydown", () => audio.unlock(), true);
  for (const button of buttons) {
    button.addEventListener("keydown", event => event.stopPropagation());
    button.addEventListener("click", event => {
      event.stopPropagation();
      audio.toggle();
      window.dispatchEvent(new Event(`arcade-sound-${game}`));
    });
  }
  return audio;
}

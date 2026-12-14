export type Scene = {
  number: number;
  title: string;
  seconds: number;
  description: string;
  camera: string;
  overlay: string;
  transition: string;
};

export type PlanInput = {
  idea: string;
  durationSec: number;
  mood: string;
};

const CAMERAS = [
  "Dahan-dahang zoom in",
  "Pan pakaliwa",
  "Pan pakanan",
  "Zoom out",
  "Tilt pataas",
  "Static (walang galaw)",
];

const TRANSITIONS = ["Fade", "Cross-dissolve", "Slide", "Cut"];

export function generateStoryboard(input: PlanInput): Scene[] {
  const count = Math.min(8, Math.max(3, Math.round(input.durationSec / 5)));
  const seconds = Math.round((input.durationSec / count) * 10) / 10;
  const idea = input.idea.trim() || "ilagay dito ang ideya ng video";
  const scenes: Scene[] = [];

  for (let i = 0; i < count; i++) {
    const first = i === 0;
    const last = i === count - 1;
    scenes.push({
      number: i + 1,
      title: first ? "Hook" : last ? "Call to Action" : `Eksena ${i + 1}`,
      seconds,
      description: first
        ? `Agaw-pansin na unang kuha tungkol sa: ${idea}. Mood: ${input.mood}.`
        : last
        ? `Pagtatapos at paalala sa manonood. Mood: ${input.mood}.`
        : `Ipakita ang bahagi ng kwento: ${idea}. Mood: ${input.mood}.`,
      camera: CAMERAS[i % CAMERAS.length],
      overlay: first ? "Pamagat o tanong na agaw-pansin" : last ? "Sundan, i-like, i-share!" : "",
      transition: last ? "Fade" : TRANSITIONS[i % TRANSITIONS.length],
    });
  }
  return scenes;
}

// who can keep you company, and what it does all day; the same lists as in nanogravity
export const ANIMALS = {
  snow: "White wolf",
  wolf: "Gray wolf",
  fox: "Fox",
  corgi: "Corgi",
  volt: "Volt the spark gecko",
  polar: "Polar bear",
  bear: "Brown bear",
  panda: "Panda",
  redpanda: "Red panda",
  capybara: "Capybara",
  cat: "Cat",
  tiger: "Tiger",
  lion: "Lion",
  elephant: "Elephant",
  deer: "Deer",
  rabbit: "Rabbit",
  hedgehog: "Hedgehog",
  owl: "Owl",
  duck: "Duckling",
  penguin: "Penguin",
  frog: "Frog",
  turtle: "Turtle",
  axolotl: "Axolotl",
  whale: "Whale",
};
export type Species = keyof typeof ANIMALS;
export type Habit = "auto" | "calm" | "play" | "sleep";
export const HABITS: { value: Habit; label: string }[] = [
  { value: "auto", label: "Follows the work" },
  { value: "calm", label: "Calm" },
  { value: "play", label: "Playful" },
  { value: "sleep", label: "Asleep" },
];

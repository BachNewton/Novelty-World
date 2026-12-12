import type { Category, Project } from "@/shared/types";

export const CATEGORIES: Category[] = [
  { name: "Games", slug: "games", description: "Multiplayer and single-player games" },
  { name: "3D Games", slug: "3d-games", parentSlug: "games", description: "Three-dimensional game worlds" },
  { name: "2D Games", slug: "2d-games", parentSlug: "games", description: "Two-dimensional game worlds" },
  { name: "Board Games", slug: "board-games", parentSlug: "games", description: "Classic board games" },
  { name: "Trivia", slug: "trivia", parentSlug: "games", description: "Test your knowledge" },
  { name: "Card Games", slug: "card-games", parentSlug: "games", description: "Classic card games" },
  { name: "Tools", slug: "tools", description: "Utilities and solvers" },
  { name: "Travel", slug: "travel", parentSlug: "tools", description: "Travel guides and catalogues" },
  { name: "Music", slug: "music", parentSlug: "tools", description: "Making and hearing music" },
  { name: "Stories", slug: "stories", description: "Original fiction, and guides to its worlds" },
];

export const PROJECTS: Project[] = [
  {
    name: "Citizens of the Federation",
    slug: "citizens-of-the-federation",
    description: "Ordinary lives in the Star Trek universe, from 2020 to First Contact",
    categorySlug: "stories",
    icon: "BookOpen",
  },
  {
    name: "Monopoly",
    slug: "monopoly",
    description: "The classic property trading board game",
    categorySlug: "board-games",
    icon: "Dice5",
  },
  {
    name: "Euchre",
    slug: "euchre",
    description: "The trick-taking card game",
    categorySlug: "card-games",
    icon: "Spade",
  },
  {
    name: "Tic Tac Toe",
    slug: "tic-tac-toe",
    description: "The classic game of X's and O's",
    categorySlug: "games",
    icon: "Hash",
  },
  {
    name: "RPG",
    slug: "rpg",
    description: "A 2D role-playing game adventure",
    categorySlug: "2d-games",
    icon: "Swords",
  },
  {
    name: "Betrayal at House on the Hill",
    slug: "betrayal",
    description: "Explore a haunted house until one friend turns traitor",
    categorySlug: "board-games",
    icon: "Ghost",
  },
  {
    name: "Risk",
    slug: "risk",
    description: "The classic game of world domination",
    categorySlug: "board-games",
    icon: "Globe",
  },
  {
    name: "Halo",
    slug: "halo",
    description: "Guess the Halo map from its image",
    categorySlug: "trivia",
    icon: "Crosshair",
  },
  {
    name: "Pokémon",
    slug: "pokemon",
    description: "Guess each Pokémon's type(s) from its sprite",
    categorySlug: "trivia",
    icon: "Sparkles",
  },
  {
    name: "Shipwright",
    slug: "shipwright",
    description: "Build voxel ships and explore an open-sea archipelago",
    categorySlug: "3d-games",
    icon: "Sailboat",
  },
  {
    name: "Frogmino",
    slug: "frogmino",
    description: "Hop, turn and squeeze your block-shaped frogs through the gaps in oncoming traffic, with a friend",
    categorySlug: "3d-games",
    icon: "Blocks",
  },
  {
    name: "Whisker Hollow",
    slug: "whisker-hollow",
    description: "A cosy garden to share: find lost kittens and baby rats, carry them home, and give them names",
    categorySlug: "3d-games",
    icon: "PawPrint",
  },
  {
    name: "Build Together",
    slug: "build-together",
    description: "Snap toy bricks together with friends in shared worlds that grow forever",
    categorySlug: "3d-games",
    icon: "Box",
  },
  {
    name: "Hearthwood",
    slug: "hearthwood",
    description: "Wander forest and mountain as a hedge-witch: forage, cook by the campfire, and befriend the cats of the woods",
    categorySlug: "3d-games",
    icon: "Cat",
  },
  {
    name: "Adventure",
    slug: "adventure",
    description: "A cozy 3D adventure, grown piece by piece",
    categorySlug: "3d-games",
    icon: "Backpack",
  },
  {
    name: "Åland Drive Unlimited",
    slug: "aland-drive",
    description: "Live the Åland life: an online open-world driving game",
    categorySlug: "3d-games",
    icon: "Car",
  },
  {
    name: "For The Stats 2",
    slug: "for-the-stats-2",
    description: "Binomial distributions for people who just wanted to hit the goblin",
    categorySlug: "tools",
    icon: "Crown",
  },
  {
    name: "Finland Catalogue",
    slug: "finland-catalogue",
    description: "Hand-picked things to do in Finland",
    categorySlug: "travel",
    icon: "Map",
  },
  {
    name: "Family Tree",
    slug: "family-tree",
    description: "A shared, dynamically laid-out family tree",
    categorySlug: "tools",
    icon: "Users",
  },
  {
    name: "Controller Tester",
    slug: "controller-tester",
    description: "Check every button, stick and trigger of a game controller",
    categorySlug: "tools",
    icon: "Gamepad2",
  },
  {
    name: "Prompt Glyphs",
    slug: "prompt-glyphs",
    description: "Every key, button and mouse prompt the games draw, and what each game binds them to",
    categorySlug: "tools",
    icon: "Keyboard",
  },
  {
    name: "Connection Test",
    slug: "connection-test",
    description: "Host and join a room from two devices and measure the round trip between them",
    categorySlug: "tools",
    icon: "Activity",
  },
  {
    name: "Bot Lab",
    slug: "bot-lab",
    description: "Watch the bots' measuring runs play out, live",
    categorySlug: "tools",
    icon: "FlaskConical",
  },
  {
    name: "Audiobook",
    slug: "audiobook",
    description: "Listen to a book chapter by chapter, picking up where you left off",
    categorySlug: "tools",
    icon: "Headphones",
  },
  {
    name: "Composer",
    slug: "composer",
    description: "Claude writes music: compare formats, synths and scores",
    categorySlug: "music",
    icon: "Music",
  },
  {
    name: "AI Compass",
    slug: "ai-compass",
    description: "Map how you build software with AI: how much you hand over, and how much you own",
    categorySlug: "tools",
    icon: "Compass",
  },
  {
    name: "Spot Access",
    slug: "spot-access",
    description: "When the shared GPU machine is free, and for how long",
    categorySlug: "tools",
    icon: "Cpu",
  },
  {
    name: "Server CPU",
    slug: "server-cpu",
    description: "How much server CPU the site has used, beside what the hosting plan includes",
    categorySlug: "tools",
    icon: "Gauge",
  },
];

/** Build the full URL path for a project (e.g., "/games/monopoly") */
export function getProjectPath(project: Project): string {
  const category = CATEGORIES.find((c) => c.slug === project.categorySlug);
  if (!category) return `/${project.slug}`;

  const segments: string[] = [];
  let current: Category | undefined = category;
  while (current) {
    segments.unshift(current.slug);
    current = current.parentSlug
      ? CATEGORIES.find((c) => c.slug === current!.parentSlug)
      : undefined;
  }
  segments.push(project.slug);
  return `/${segments.join("/")}`;
}

/** Find a project by its URL slug segments (e.g., ["games", "monopoly"]).
 *  Walks from the longest prefix to the shortest so that nested project routes
 *  (e.g., /tools/travel/finland-catalogue/<idea-slug>) still resolve to the
 *  parent project. */
export function findProjectBySlug(slug: string[]): Project | undefined {
  for (let end = slug.length; end >= 2; end--) {
    const projectSlug = slug[end - 1];
    const categorySlug = slug[end - 2];
    const project = PROJECTS.find(
      (p) => p.slug === projectSlug && p.categorySlug === categorySlug
    );
    if (project) return project;
  }
  return undefined;
}

/** Get categories organized as a tree */
export function getCategoryTree(): (Category & { children: Category[] })[] {
  const roots = CATEGORIES.filter((c) => !c.parentSlug);
  return roots.map((root) => ({
    ...root,
    children: CATEGORIES.filter((c) => c.parentSlug === root.slug),
  }));
}

/** Get all projects in a category (including subcategories) */
export function getProjectsByCategory(categorySlug: string): Project[] {
  const childSlugs = CATEGORIES
    .filter((c) => c.parentSlug === categorySlug)
    .map((c) => c.slug);
  const allSlugs = [categorySlug, ...childSlugs];
  return PROJECTS.filter((p) => allSlugs.includes(p.categorySlug));
}

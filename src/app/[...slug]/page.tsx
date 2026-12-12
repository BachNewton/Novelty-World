import { notFound } from "next/navigation";
import Link from "next/link";
import dynamic from "next/dynamic";
import { findProjectBySlug, PROJECTS, getProjectPath } from "@/shared/lib/constants";
import { Button } from "@/shared/components/ui/button";
import { IDEAS as FINLAND_IDEAS } from "@/projects/finland-catalogue/ideas";
import type { Metadata } from "next";
import { projectOgImage } from "../og/project-og-images";

// Project component registry — lazy loaded
const PROJECT_COMPONENTS: Partial<Record<string, React.ComponentType>> = {
  "tic-tac-toe": dynamic(() =>
    import("@/projects/tic-tac-toe").then((m) => ({ default: m.TicTacToe })),
  ),
  euchre: dynamic(() =>
    import("@/projects/euchre").then((m) => ({ default: m.Euchre })),
  ),
  rpg: dynamic(() =>
    import("@/projects/rpg").then((m) => ({ default: m.RpgGame })),
  ),
  halo: dynamic(() =>
    import("@/projects/halo").then((m) => ({ default: m.HaloMapTrivia })),
  ),
  pokemon: dynamic(() =>
    import("@/projects/pokemon").then((m) => ({ default: m.PokemonTrivia })),
  ),
  "finland-catalogue": dynamic(() =>
    import("@/projects/finland-catalogue").then((m) => ({
      default: m.FinlandCatalogue,
    })),
  ),
  "family-tree": dynamic(() =>
    import("@/projects/family-tree").then((m) => ({ default: m.FamilyTree })),
  ),
  monopoly: dynamic(() =>
    import("@/projects/monopoly").then((m) => ({ default: m.Monopoly })),
  ),
  shipwright: dynamic(() =>
    import("@/projects/shipwright").then((m) => ({ default: m.Shipwright })),
  ),
  frogmino: dynamic(() =>
    import("@/projects/frogmino").then((m) => ({ default: m.Frogmino })),
  ),
  "whisker-hollow": dynamic(() =>
    import("@/projects/whisker-hollow").then((m) => ({ default: m.WhiskerHollow })),
  ),
  betrayal: dynamic(() =>
    import("@/projects/betrayal").then((m) => ({ default: m.Betrayal })),
  ),
  risk: dynamic(() =>
    import("@/projects/risk").then((m) => ({ default: m.Risk })),
  ),
  "for-the-stats-2": dynamic(() =>
    import("@/projects/for-the-stats-2").then((m) => ({ default: m.ForTheStats2 })),
  ),
  "controller-tester": dynamic(() =>
    import("@/projects/controller-tester").then((m) => ({ default: m.ControllerTester })),
  ),
  "prompt-glyphs": dynamic(() =>
    import("@/projects/prompt-glyphs").then((m) => ({ default: m.PromptGlyphs })),
  ),
  "connection-test": dynamic(() =>
    import("@/projects/connection-test").then((m) => ({ default: m.ConnectionTest })),
  ),
  "build-together": dynamic(() =>
    import("@/projects/build-together").then((m) => ({ default: m.BuildTogether })),
  ),
  hearthwood: dynamic(() =>
    import("@/projects/hearthwood").then((m) => ({ default: m.Hearthwood })),
  ),
  adventure: dynamic(() =>
    import("@/projects/adventure").then((m) => ({ default: m.Adventure })),
  ),
  "aland-drive": dynamic(() =>
    import("@/projects/aland-drive").then((m) => ({ default: m.AlandDrive })),
  ),
  "bot-lab": dynamic(() =>
    import("@/projects/bot-lab").then((m) => ({ default: m.BotLab })),
  ),
  "citizens-of-the-federation": dynamic(() =>
    import("@/projects/stories").then((m) => ({ default: m.CitizensOfTheFederation })),
  ),
  audiobook: dynamic(() =>
    import("@/projects/audiobook").then((m) => ({ default: m.Audiobook })),
  ),
  composer: dynamic(() =>
    import("@/projects/composer").then((m) => ({ default: m.Composer })),
  ),
  "ai-compass": dynamic(() =>
    import("@/projects/ai-compass").then((m) => ({ default: m.AiCompass })),
  ),
  "spot-access": dynamic(() =>
    import("@/projects/spot-access").then((m) => ({ default: m.SpotAccess })),
  ),
  "server-cpu": dynamic(() =>
    import("@/projects/server-cpu").then((m) => ({ default: m.ServerCpu })),
  ),
};

interface Props {
  params: Promise<{ slug: string[] }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const project = findProjectBySlug(slug);
  if (!project) return {};
  // A page's openGraph replaces the layout's whole, so it restates the site name.
  return {
    title: `${project.name} — Novelty World`,
    description: project.description,
    openGraph: {
      title: project.name,
      description: project.description,
      siteName: "Novelty World",
      images: [await projectOgImage(project)],
    },
  };
}

export function generateStaticParams() {
  const projectParams = PROJECTS.map((project) => ({
    slug: getProjectPath(project).slice(1).split("/"),
  }));

  const finlandProject = PROJECTS.find((p) => p.slug === "finland-catalogue");
  const finlandBase = finlandProject
    ? getProjectPath(finlandProject).slice(1).split("/")
    : [];
  const ideaParams = FINLAND_IDEAS.map((idea) => ({
    slug: [...finlandBase, idea.slug],
  }));
  const favoritesParam = finlandBase.length
    ? [{ slug: [...finlandBase, "favorites"] }]
    : [];

  return [...projectParams, ...ideaParams, ...favoritesParam];
}

export default async function ProjectPage({ params }: Props) {
  const { slug } = await params;
  const project = findProjectBySlug(slug);

  if (!project) {
    notFound();
  }

  const ProjectComponent = PROJECT_COMPONENTS[project.slug];

  if (ProjectComponent) {
    return <ProjectComponent />;
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 px-4 text-center">
      <h1 className="text-3xl font-bold">{project.name}</h1>
      <p className="text-text-secondary">{project.description}</p>
      <p className="text-sm text-text-muted">Coming soon</p>
      <Link href="/">
        <Button variant="secondary">Back to Novelty World</Button>
      </Link>
    </div>
  );
}

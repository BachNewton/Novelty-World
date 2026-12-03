import { ADVENTURE_CREDITS } from "@/projects/adventure/credits";
import { ALAND_DRIVE_CREDITS } from "@/projects/aland-drive/credits";
import { AUDIOBOOK_CREDITS } from "@/projects/audiobook/credits";
import { BUILD_TOGETHER_CREDITS } from "@/projects/build-together/credits";
import { FAMILY_TREE_CREDITS } from "@/projects/family-tree/credits";
import { HALO_CREDITS } from "@/projects/halo/credits";
import { POKEMON_CREDITS } from "@/projects/pokemon/credits";
import { RISK_CREDITS } from "@/projects/risk/credits";
import { RPG_CREDITS } from "@/projects/rpg/credits";
import { SHIPWRIGHT_CREDITS } from "@/projects/shipwright/credits";
import { STORIES_CREDITS } from "@/projects/stories/credits";
import { WHISKER_HOLLOW_CREDITS } from "@/projects/whisker-hollow/credits";
import { getProjectPath, PROJECTS } from "@/shared/lib/constants";
import { SITE_CREDITS, type Credit } from "@/shared/lib/credits";

// Each project's credits, by project slug. A project that shows anyone
// else's work registers its list here.
export const PROJECT_CREDITS: Partial<Record<string, readonly Credit[]>> = {
  adventure: ADVENTURE_CREDITS,
  "aland-drive": ALAND_DRIVE_CREDITS,
  audiobook: AUDIOBOOK_CREDITS,
  "build-together": BUILD_TOGETHER_CREDITS,
  "family-tree": FAMILY_TREE_CREDITS,
  halo: HALO_CREDITS,
  pokemon: POKEMON_CREDITS,
  risk: RISK_CREDITS,
  rpg: RPG_CREDITS,
  shipwright: SHIPWRIGHT_CREDITS,
  "citizens-of-the-federation": STORIES_CREDITS,
  "whisker-hollow": WHISKER_HOLLOW_CREDITS,
};

export interface CreditGroup {
  name: string;
  href: string;
  credits: readonly Credit[];
}

// The site's own credits first, then each project's in directory order.
export const CREDIT_GROUPS: readonly CreditGroup[] = [
  { name: "Novelty World", href: "/", credits: SITE_CREDITS },
  ...PROJECTS.flatMap((project) => {
    const credits = PROJECT_CREDITS[project.slug];
    return credits ? [{ name: project.name, href: getProjectPath(project), credits }] : [];
  }),
];

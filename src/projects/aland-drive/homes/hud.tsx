"use client";

import { Armchair, CarFront, Check, Footprints, Gauge, House } from "lucide-react";
import { Prompt } from "@/shared/components/prompts";
import type { InputKind } from "@/shared/lib/input";
import { CarCard, Pill } from "../dealership/hud";
import { BINDINGS } from "../input/controls";
import type { HomeReading } from "./visit";

/*
 * What the page shows at home: stopped in the garage, the way out of the car, and on foot, at a car, its figures and
 * what can be done with it, each a glyph and an icon as a dealership's are.
 */

const MARK = "var(--color-aland-drive-dealer-mark)";

export function HomeHud({ reading, input }: { reading: HomeReading | null; input: InputKind }) {
  if (reading === null) return null;
  if (reading.kind === "parked") {
    return (
      <div className="pointer-events-none absolute bottom-24 left-1/2 -translate-x-1/2">
        <Pill label={`Get out at ${reading.name}`}>
          <Prompt binding={BINDINGS.challenge} input={input} />
          <House aria-hidden className="size-5 shrink-0" style={{ color: MARK }} />
          <Footprints aria-hidden className="size-5 shrink-0" />
        </Pill>
      </div>
    );
  }
  const { car } = reading;
  if (car === null) return null;
  return (
    <>
      <CarCard id={car.id} yours={car.yours} />
      <div className="pointer-events-none absolute bottom-24 left-1/2 flex -translate-x-1/2 gap-3">
        <Pill label="Rev it, held">
          <Prompt binding={BINDINGS.rev} input={input} />
          <Gauge aria-hidden className="size-5" style={car.revving ? { color: MARK } : undefined} />
        </Pill>
        <Pill label={car.seated ? "Get out" : "Sit in it"}>
          <Prompt binding={BINDINGS.cockpit} input={input} />
          <Armchair aria-hidden className="size-5" style={car.seated ? { color: MARK } : undefined} />
        </Pill>
        <Pill label="Drive it">
          <Prompt binding={BINDINGS.challenge} input={input} />
          {car.yours && <Check aria-hidden className="size-5" style={{ color: MARK }} />}
          <CarFront aria-hidden className="size-5" />
        </Pill>
      </div>
    </>
  );
}

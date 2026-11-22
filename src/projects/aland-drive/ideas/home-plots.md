# Where the twelve homes go

**A proposal: the owner hasn't chosen any of these plots.** It is twelve plots for the homes, three for each of four designs, and a runner-up for each design. Nothing here is built.

Decided before it: the four designs (a red cottage with a sauna on the shore for 1 car, a farmhouse with a barn garage for 2, a Mariehamn wooden villa for 2, a modern house on the rocks for 4), three plots each, that homes are fast-travel points spread over the island, that the view is what a home is for, and that a car drives straight out of the garage on to the road.

## In short

- Every municipality of the main island has a home. Mariehamn has two villas and Saltvik two homes, far apart. The third villa is at Kastelholm rather than Godby, for the castle in front of its balcony.
- Outside Mariehamn no two homes are nearer than 6.2 km.
- **None of the sixteen needs a tile rebuilt.** No drawn building, mapped building, wall, wire, dock, placed thing, figure or parked car of the tiles was found on a plot or in a drive. Trees are the only thing to go, and the home system clears them as a tile lands.
- A view is judged from the game without its house, from standing eye height where the terrace or balcony will be.
- **Only the modern house has a design to check against.** Its lines were run through the home system's `tools/home-check.ts`. The cottage, farmhouse and villa were measured on their old briefs' shapes, so each of those lines is checked again when its design exists.

## The twelve, and the runners-up

East and north are the model's origin in EPSG:3067. The yaw is the home system's: the terrace looks along -z, the road is at +z, and the bearing is that look in degrees clockwise from grid north. The road point is where the drive meets the road, as a site's line in `homes/sites.ts` takes it. CR, FR, VR and MR are the runners-up.

| | Design | Municipality | Place or road | East | North | Yaw | Bearing | Road point, east, north |
|---|---|---|---|---|---|---|---|---|
| C1 | Cottage | Geta | Johannesskärsvägen | 111484.0 | 6716672.7 | 0.282 | 344° | 111504.6, 6716631.7 |
| C2 | Cottage | Jomala | Djurvik, a lane on Norrstrandsvägen | 96702.0 | 6686277.5 | 1.857 | 254° | 96727.8, 6686294.2 |
| C3 | Cottage | Lumparland | Sjöängsstigen | 127366.7 | 6683587.9 | -0.686 | 39° | 127345.4, 6683534.7 |
| F1 | Farmhouse | Hammarland | Östergårds | 98362.0 | 6692232.0 | 2.509 | 216° | 98362.3, 6692249.9 |
| F2 | Farmhouse | Finström | Tjudöholmsvägen | 109808.0 | 6707736.0 | 3.136 | 180° | 109795.8, 6707765.8 |
| F3 | Farmhouse | Saltvik | Långbergsödavägen | 120538.0 | 6704112.0 | 1.875 | 253° | 120559.4, 6704131.7 |
| V1 | Villa | Mariehamn | Badhusberget, 170 m of lane to Neptunigatan | 107130.0 | 6683627.0 | 2.410 | 222° | 107136.9, 6683651.1 |
| V2 | Villa | Mariehamn | Östra hamnen, Ångbåtsbryggan | 108269.0 | 6683232.8 | 1.700 | 263° | 108287.2, 6683246.7 |
| V3 | Villa | Sund | Kastelholm, Slottsvägen | 117304.1 | 6697502.9 | -0.406 | 23° | 117292.5, 6697461.2 |
| M1 | Modern | Eckerö | A lane on Rödklobbsvägen | 83869.9 | 6701871.0 | 2.423 | 221° | 83920.1, 6701920.6 |
| M2 | Modern | Lemland | Gillskär | 119635.7 | 6668927.9 | 1.982 | 246° | 119676.8, 6668928.5 |
| M3 | Modern | Saltvik | 240 m of lane to Tistronören | 122946.4 | 6710108.2 | -0.655 | 38° | 122926.5, 6710099.0 |
| CR | Cottage | Eckerö | Trutvägen | 91888.8 | 6708075.9 | 1.518 | 273° | 91904.7, 6708083.3 |
| FR | Farmhouse | Lumparland | Dahlsvägen | 127184.0 | 6686472.0 | -2.972 | 170° | 127169.0, 6686492.2 |
| VR | Villa | Mariehamn | The park by Österleden | 108230.0 | 6684594.0 | -1.575 | 90° | 108202.3, 6684582.1 |
| MR | Modern | Eckerö | Skeppsvik, a lane on Industrivägen | 85912.0 | 6698066.0 | 2.470 | 218° | 85937.5, 6698097.3 |

V2 and V3 face their view from the front balcony, over the street, so their view is the opposite way to their bearing.

## The views

Each link opens the game's free camera at that standing eye, looking the way the view is best, which for some is a little off square. Add `&hour=15&date=2026-07-15&weather=clear` for the light they were judged in.

| | What's seen | Link, after the site's address |
|---|---|---|
| C1 | Pale granite, open sea to the north and a wooded island along half the horizon | `/games/3d-games/aland-drive?at=111482.7,6716677.1,2.68,0.561,-0.035` |
| C2 | Red granite shore curving to a point, skerries on a western horizon for the sunset | `/games/3d-games/aland-drive?at=96697.6,6686276.2,3.00,1.194,-0.035` |
| C3 | A sheltered bay over the reeds: sailboats moored, a jetty, wooded points and islands beyond | `/games/3d-games/aland-drive?at=127369.6,6683591.5,2.83,-0.965,-0.035` |
| F1 | A sheep meadow inside stone walls, forest all round | `/games/3d-games/aland-drive?at=98363.8,6692222.6,2.51,2.509,-0.035` |
| F2 | A field to a rising wood, apple orchards beside it | `/games/3d-games/aland-drive?at=109815.0,6707729.5,2.99,3.136,-0.035` |
| F3 | Meadow to a forested hill with bare cliffs in it | `/games/3d-games/aland-drive?at=120533.9,6704103.4,2.64,1.875,-0.035` |
| V1 | From 42 m up: the roofs, Pommern's masts, Västerhamn and the sound out to sea | `/games/3d-games/aland-drive?at=107128.4,6683620.7,7.06,2.759,-0.035` |
| V2 | The marina's masts across the quay, the bay behind them | `/games/3d-games/aland-drive?at=108275.9,6683230.7,5.48,-1.442,-0.035` |
| V3 | Kastelholm castle filling the balcony's view, over a meadow | `/games/3d-games/aland-drive?at=117298.7,6697498.0,5.98,2.491,-0.035` |
| M1 | A granite cove and low skerries, open sea between them | `/games/3d-games/aland-drive?at=83854.6,6701855.8,2.61,1.864,-0.035` |
| M2 | The island's south end: bare rock, a wooded headland, open sea | `/games/3d-games/aland-drive?at=119615.4,6668920.7,3.19,2.541,-0.035` |
| M3 | A bowl of red rock, the north-eastern archipelago out in front | `/games/3d-games/aland-drive?at=122960.7,6710124.3,2.52,-0.655,-0.035` |
| CR | A red granite ledge, outer skerries along a western horizon | `/games/3d-games/aland-drive?at=91884.2,6708076.1,2.89,1.518,-0.035` |
| FR | A meadow closed all round by pine forest, the quietest of the farms | `/games/3d-games/aland-drive?at=127192.0,6686466.8,2.62,-2.972,-0.035` |
| VR | Lawn down to Slemmern's open water, small boats on it | `/games/3d-games/aland-drive?at=108235.8,6684597.0,6.28,-1.575,-0.035` |
| MR | Rock and open sea to the south-west, the barest of the modern views | `/games/3d-games/aland-drive?at=85897.4,6698050.1,2.46,1.981,-0.035` |

## The ground

Read on the built tiles' ground (4 m), with the raw 2 m elevation model beside it. The range is the land's under every footprint. The floor is how far it stands over the lowest of that land, so how tall the plinth is. The slope is the steepest over any 4 m of a footprint. Water and road are from the footprint, and "over 60" is as far as the water's distance is stored. The building is the nearest on the map to the plot's edge, the house the nearest dwelling or holiday house to the origin.

| | Range | In the 2 m model | Floor over lowest | Slope | Water | Road | Building | House | Trees cleared |
|---|---|---|---|---|---|---|---|---|---|
| C1 | 1.11 m | 1.29 m | 1.43 m | 10% | 5 m | 38 m | 73 m | 95 m | 0 |
| C2 | 0.85 m | 0.90 m | 1.49 m | 9% | 11 m | 22 m | 71 m | 95 m | 3 |
| C3 | 0.38 m | 0.41 m | 0.98 m | 5% | 5 m | 34 m | 41 m | 84 m | 0 |
| F1 | 0.35 m | 0.41 m | 0.45 m | 3% | over 60 m | 9 m | 233 m | 289 m | 0 |
| F2 | 1.02 m | 1.01 m | 1.12 m | 6% | over 60 m | 17 m | 191 m | 223 m | 0 |
| F3 | 0.47 m | 0.46 m | 0.57 m | 3% | over 60 m | 12 m | 161 m | 232 m | 0 |
| V1 | 2.12 m | 2.26 m | 2.22 m | 17% | over 60 m | 14 m | 32 m | 130 m | 4 |
| V2 | 0.56 m | 0.74 m | 0.66 m | 6% | 22 m | 11 m | 14 m | 179 m | 4 |
| V3 | 0.76 m | 0.63 m | 0.86 m | 10% | 9 m | 11 m | 34 m | 133 m | 0 |
| M1 | 2.01 m | 2.06 m | 2.11 m | 11% | 15 m | 31 m | 30 m | 54 m | 0 |
| M2 | 2.00 m | 2.16 m | 2.10 m | 13% | 7 m | 29 m | 33 m | 55 m | 0 |
| M3 | 2.22 m | 2.30 m | 2.32 m | 19% | 10 m | 11 m | 82 m | 168 m | 6 |
| CR | 1.26 m | 1.40 m | 1.36 m | 9% | 2 m | 8 m | 119 m | 138 m | 0 |
| FR | 0.45 m | 0.47 m | 0.55 m | 3% | over 60 m | 11 m | 332 m | 372 m | 0 |
| VR | 1.17 m | 1.28 m | 1.27 m | 11% | over 60 m | 19 m | 122 m | 228 m | 5 |
| MR | 1.59 m | 1.60 m | 1.70 m | 10% | 2 m | 10 m | 38 m | 193 m | 23 |

A plot was dropped for a footprint in water or on a road, a floor over its lowest land by more than 2.2 m for a cottage, 1.6 m for a farmhouse, 2.3 m for a villa or 3.5 m for the modern house (whose plinth runs 3.6 m down), or anything of the map's on it. The sea washes up to 2% of the seaward edge of the plots of C3, CR and MR, never a footprint, which the home system allows.

## The drives

From the forecourt to the carriageway's edge, laid as the home system lays a drive: lifted over the land and graded at 12% at most. "Off straight" is the angle of the road point from straight out of the garage. It matters: the home system's check drives every car home with the road 18° off, and none with it 70° or more off.

| | Length | Steepest as laid | Steepest of the land under it | Off straight | Joins |
|---|---|---|---|---|---|
| C1 | 38 m | 1% | 6% | 0° | Unclassified road |
| C2 | 23 m | 1% | 4% | 1° | Service lane |
| C3 | 49 m | 7% | 7% | 10° | Residential road |
| F1 | 9 m | 4% | 4% | 4° | Residential road |
| F2 | 24 m | 12% | 20%, the roadside ditch | 3° | Residential road |
| F3 | 20 m | 4% | 9% | 4° | Tertiary road |
| V1 | 14 m | 8% | 8% | 2° | Service road up the hill |
| V2 | 11 m | 10% | 11% | 0° | Residential road |
| V3 | 34 m | 12% | 20%, the road's bank | 9° | Tertiary road |
| M1 | 62 m | 12% | 10% | 0° | Service lane |
| M2 | 31 m | 6% | 6% | 18° | Unclassified road |
| M3 | 11 m | 9% | 4% | 18° | Service lane |
| CR | 9 m | 8% | 8% | 0° | Unclassified road |
| FR | 17 m | 4% | 11% | 1° | Unclassified road |
| VR | 19 m | 3% | 12% | 2° | Secondary road |
| MR | 33 m | 4% | 5% | 7° | Service lane |

Every road joined is one the GPS routes on from Eckerö.

## The modern house's lines against the home system's check

`tools/home-check.ts` on the `aland-drive/home-foundation` branch at 7615ccd2, in full, with every car on the list:

| | Driven out | Driven home | Result |
|---|---|---|---|
| M1 | 156 of 156 | 39 of 39 | Nothing broken |
| M2 | 156 of 156 | 39 of 39 | Nothing broken |
| M3 | 156 of 156 | 39 of 39 | **One thing broken**: one car (kobb) thrown at the deck at 16 m/s from the sea's side comes to rest in it. Every nearby line tried had the same kind of failure, so it wants a fix in the deck or the design |
| MR | 156 of 156 | 39 of 39 | Nothing broken |

The check is sensitive to a site's last decimetre, so a moved line is checked again. At some origins a wheel's ray finds a drop of 0.2–0.8 m on the exact line where the garage's floor meets the forecourt (z = 0), gone 10 cm away. `--try=waterfront,83861.5,6701863.2,1.73,83885.7,6701815.3 --quick` shows it.

M2 is 23 m from the branch's provisional `lemland-skerry`, which passes too. M2 is proposed in its place for standing at the water and further from the cabins behind.

## The church bells

The game plays a bell at a loudness that falls as one over the distance and drops it under 0.01: 4 km outdoors, 1.4 km indoors, where 35% comes through the walls. It is said to be faint at a kilometre, and only the eight loudest placed sounds play at once.

| | Church | From the balcony | Loudness | On the balcony | Indoors |
|---|---|---|---|---|---|
| V1 | S:t Görans | 576 m | 0.069 | Heard | Heard |
| V2 | S:t Görans | 697 m | 0.057 | Heard | Heard |
| V3 | Sund | 2,522 m | 0.016 | Very faint: no more than a hint | Silent |
| VR | S:t Görans | 1,486 m | 0.027 | Faint | Silent |

This is worked out from the game's rule. Nobody has listened at these balconies.

## The spread

| | Nearest other home | Straight | By road |
|---|---|---|---|
| C1 | F2 | 9.1 km | 11.5 km |
| C2 | F1 | 6.2 km | 11.9 km |
| C3 | M2 | 16.6 km | 21.7 km |
| F1 | C2 | 6.2 km | 11.9 km |
| F2 | C1 | 9.1 km | 11.5 km |
| F3 | M3 | 6.5 km | 7.9 km |
| V1 | V2 | 1.2 km | 1.9 km |
| V2 | V1 | 1.2 km | 1.9 km |
| V3 | F3 | 7.4 km | 10.5 km |
| M1 | F1 | 17.4 km | 26.6 km |
| M2 | C3 | 16.6 km | 21.7 km |
| M3 | F3 | 6.5 km | 7.9 km |

The share of the island's roads within a drive of some home, over the game's road network at the speeds the GPS reckons by:

| A drive of | All routable roads, 3,169 km | Public roads, 1,828 km | Main and through roads, 530 km |
|---|---|---|---|
| 3 minutes | 10% | 12% | 17% |
| 5 minutes | 25% | 28% | 40% |
| 8 minutes | 53% | 58% | 75% |
| 5 km | 23% | 24% | 28% |

Homes are out at the shores for their views, so as fast-travel points they reach the coasts well and the middle less well. Where coverage matters more than a view, the gap to fill is round Godby.

## Swapping in a runner-up

| Runner-up | For | What changes |
|---|---|---|
| CR | Any cottage | Eckerö gets a second home, 10 km from M1. For C1, Geta has none; for C2, Jomala none; for C3, Lumparland none |
| FR | Any farmhouse | It is 2.9 km from C3. For F1, Hammarland has none; for F2, Finström none; for F3, Saltvik keeps M3 |
| VR | Any villa | It is 1.4–1.5 km from the other town villa. For V3, all three villas bunch in town and Sund has none |
| MR | Best for M1 | For M1, Eckerö keeps a home. For M2, Lemland has none; for either M2 or M3 it is 4.3 km from M1 |

## What to know before choosing

These are real places. Each was looked at on the 2025 orthophoto, and none takes a house. Even so:

- **The farms stand on someone's field or meadow.** F1 is also 110 m from a mapped ancient monument.
- **V2 and VR take public park**, and V2's drive crosses a row of harbour parking that the photo shows and the tiles don't have.
- **V1 is in the wooded park on Badhusberget**, under the water tower.
- **V3 is in the castle's surroundings**, its plot and drive 33 m from the castle's walls, and 220 m from the nearest mapped monument. No protected area in the data covers it, but it is the boldest of the twelve. Its drive meets the road 10 m from a gate of the Kastelholm race.
- **M1 and M2 have holiday cabins about 55 m away**, and M1's drive ends on the lane that serves one. C3's drive ends where a lane serves houses.
- **M3's forecourt has a pale patch in the photo** that isn't on the map, perhaps cleared ground.
- **The home system's `homes/CLAUDE.md`, on its branch, says there is no fast travel**, while this proposal's brief says homes are fast-travel points. That wants one answer.

## Not checked

- No home was stood on a plot and looked out of. The views have no house, railing or cleared trees in them, and were judged at one hour on a summer afternoon: no night, winter, fog or traffic.
- The cottage, farmhouse and villa weren't driven: their designs don't exist, so their footprints, eye points, forecourts and straight-out lines come from the old briefs, and may move by some metres when they do.
- The modern house's lines were checked in the simulation alone, never played.
- Nobody visited a place, checked a land register, a plan or a protection order beyond the Topographic Database's and OpenStreetMap's areas, or looked for buildings newer than the 2025 photo.
- Frame cost at the plots wasn't counted, and the bells weren't listened to.

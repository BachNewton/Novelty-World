# Input

What each key, mouse button, pad button and touch does in each mode, read once a frame with presses as actions.

## Controls

| | Keyboard and mouse | Controller | Touch (Play only) |
|---|---|---|---|
| Move (Play) / slide the camera (Design) | WASD | left stick | the stick, low on the left |
| Look (Play) / orbit the camera (Design) | the mouse under pointer lock (Play); the right button dragged (Design) | right stick | drag |
| Run / slide fast | Shift | left stick click | the stick to its rim |
| Jump (Play) | Space | A | jump button |
| Slide the camera with the pointer (Design) | the middle button dragged | | |
| Zoom (Design, and Play's third-person view) | the wheel (in Design toward the pointer) | RT in, LT out | |
| Place | left click | RB | place button |
| Remove | right click | LB | remove button |
| Take a brick's shape and colour, or the ground's colour | middle click or F | X | |
| Give the brick aimed at the colour and material in hand | R | RT (Play), A (Design) | restyle button, above place |
| Turn the brick | Q | B | turn button |
| Material: solid, see-through or glowing, in turn | T, in play or in the picker; the picker's switch | the picker's switch | the picker's switch |
| Shape | 1–9, 0, - and = (the keyboard's top row, a slot each), the wheel in Play's first person | d-pad left and right | tap the hotbar |
| Open hand, holding no brick (Play) | X | d-pad left, past the first slot | tap the open hand |
| Colour, and every shape | the arrows, or WASD with Alt held; E opens the picker | d-pad up and down; Y opens the picker | tap the picker's button, after the hotbar's slots |
| Play / Design | Tab | View | |
| Third-person view (Play) | V | R3 | the button under the menu button |
| Menu | Esc | Menu | the menu button, top right |
| Take up or put down the brush (Design) | B | R3, which steps place, the brush and the lift tool in turn | |
| Paint (Design, brush in hand) | left button held | RB held | |
| Brush size (Design, brush in hand) | [ and ] | d-pad left and right | |
| Take up or put down the lift tool (Design) | G | R3, in the same turn | |
| Lift a piece, or set the one carried down (Design, lift tool in hand) | left click | RB | |
| Let a carried piece go where it stands | right click, or Esc | LB | |
| Turn a carried piece | Q | B | |
| Debug menu | \` (the key left of 1, by its place on the keyboard) | | |

- **The hotbar's keys go by the keys' places**, whatever the layout.
- **Restyling is the eyedropper's opposite**, and does nothing where the brick already has the hand's colour and material. A pad has no button free in both modes for it: Play's first person has no zoom, so it takes RT there (the third-person view, zooming on it, builds nothing), and Design has no jump, so it takes A.
- **A pad places and removes on its bumpers in both modes**, which leaves the triggers free to zoom Design's camera and Play's third-person view; the d-pad steps the hotbar along its row with left and right, and the colour with up and down, a press a step. With the brush in hand, the d-pad's left and right size it rather than step the shape, which means nothing to the brush.
- **The colour moves round the palette's grid.** The arrow keys move a press a step: left and right along its reading order, as the d-pad's up and down do, and up and down a row in the same column. The d-pad's left and right are the hotbar's, so a pad walks the grid in reading order alone. WASD with Alt held do the same as the arrows, so the left hand picks a colour without leaving them; while Alt is held WASD neither walk nor slide the camera, and a key still held when Alt is let go moves again. **The game takes Alt's own presses from the browser while it has the keyboard**, so Alt+D doesn't jump to the address bar, nor Alt let go to the browser's menu.
- **The debug menu's key** works never while typing, or while another overlay is open; \` or Esc closes it.

## Pointer lock and the pointer

- **Play mode plays under pointer lock**, as a block game does: a click on the world takes the lock, and while it is held the mouse looks and its buttons place and remove. Losing it mid-play (Esc, another window) opens the menu; an overlay (the picker, the menu) takes the controls and lets the pointer go, and closing it takes the lock again.
- **Design mode keeps the pointer free**, as an editor does: it points at where a click builds, and the right and middle buttons held and dragged move the camera, so only a right click that barely moved removes, and only a middle click that barely moved takes a brick's shape and colour.
- **A click acts where it lands.** In Design mode the aim is taken again from the pointer as the click arrives, rather than from the last frame drawn.
- **Design's left click uses its tool** (place, remove, paint, or lift), chosen from the tools at the left, for a builder on a trackpad, who reaches removing without a right button. Taking a brick's shape and colour is F wherever the pointer is, so it needs no tool. B takes up the brush and puts it down for placing, and G the lift tool (G for grab, as in an editor), so a keyboard reaches them without the panel. A pad has no button free in Design for each, so R3 steps through the tools it builds with, place, the brush and the lift tool, in turn; it leaves out the eraser, since LB removes whatever the tool.
- **While a piece is carried, removing and the menu let it go** where it stands, nothing moved: the right click, Esc and LB. The menu opens on the next Esc.

## The third-person view acts on nothing

In Play's third-person view nothing builds: no aim, ghost or aim line, and placing, removing, the eyedropper, turning, the picker and every change of shape or colour do nothing. Esc still opens the menu.

## Touch

Touch plays Play mode only, upright on a phone: a thumb low on the left is a move stick from where it lands (pushed to its rim, it runs), a drag anywhere else looks round, and the right thumb's buttons jump, place, remove, turn and restyle the brick at the crosshair; the hotbar is along the bottom. A button under the menu button, lit while it is on, switches the third-person view, which keeps only the stick, the look and the jump, the jump where it was. Design mode, being for a desktop, has no touch controls, and its switch is hidden while touch is the input in use.

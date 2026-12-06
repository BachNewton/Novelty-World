# The page and the overlay

The lobby, and the overlay over a world in play: the HUD, the hotbar and the picker, the menus. React owns only these; the frame loop owns the scene.

## The lobby

- **A visit starts in the lobby**: the player's name (the site's own profile, seen and changed with the shared `ProfileEditor`) and character (kept in this browser), the worlds, most recently changed first, each with its brick count, its last change and who is in it now, and a world of one's own by naming it, told when the name is taken. A world's id is in the address (`?world=<id>`), so a link joins it; a link to no world says so.
- **Each character is shown by its own model**, drawn once into a picture as the lobby opens; a world's players are shown by their characters' pictures, their names on hover.
- **Ages are told from the newest moment the lobby knows of** (the list's reading, or the latest change heard since), so they move on with the events that change the list, with no clock ticking.
- **Deleting a world**: a world held (as Monopoly's and Risk's games are, with `useHoldToActivate` and the same wash sweeping across it), or given Delete on the keyboard or X on a pad, asks on a screen of its own. What follows is in `world/CLAUDE.md`; a player in the world as it goes is shown a screen saying who deleted it, leading back to the lobby.

## The screen in play stays clear

- **Its top left shows only the Play/Design switch**, and beneath it the connection only while it isn't connected (connecting, reconnecting, lost), so a problem shows during play, a good connection shows nothing, and the switch never moves when it comes or goes.
- **The world's name and who is in it** (how many, the player among them, and their names, the player's own first and ringed in orange) are in the menu, beside the way back to building, the Graphics screen and the way out to the lobby; touch opens it with a button in the top right, under the frame meter.
- **In Play's third-person view the screen keeps only the frame meter**, and the connection while it isn't connected.
- **The hand's prompts stand in a row above the hotbar** on a keyboard or a pad, each with its control on the input in use and dimmed while it has nothing to do: placing, removing in Play, turning the brick (its arrow turned as the brick is, and a click turns it too), taking a brick, giving the brick aimed at the hand's colour and material (lit only where that would change it), and the third-person view or the brush; touch has its own buttons for them. With the brush in hand they show painting and the size in place of placing and turning, and show neither removing nor the camera: the tools show the one, and an editor's camera is known by hand.
- **Design's tools stand at the left**, each brick a click would take away lit when removing; with the brush in hand its seven sizes stand beside them, each a square as big as its size in the colour it paints.
- **With the lift tool in hand the prompts show lifting**, lit while the brick under the pointer would lift; carrying a piece, setting it down (lit while it would land), turning it, and letting it go. On a keyboard the brush's and the lift tool's keys stand at the end; on a pad R3 does, showing the tool it steps to next.
- **The palette's grid shows only while the colour is being chosen.** While the colour moves, by the arrows, Alt with WASD or the d-pad, and from the moment Alt goes down, the grid stands at the middle of the right edge, the colour held raised over its neighbours and ringed in orange; it floats over the screen, moving nothing, and fades a second after the last step or after Alt is let go.
- **Menus (and the Graphics screen's slider), the picker and the lobby are moved round by pad** (`usePadNavigation`), with the buttons' prompts shown for the input last used.

## The brick selector

- **It shows the kit's own models.** Each shape's picture is its model, drawn in the colour and material held (a see-through picture lets its tile show through it, as the world shows through glass; a glowing one sits on the night's dark with a halo of its colour round it). Every picture carries its size ("2×4") in a small tag: the numbers of the kit's name, or the footprint where the name has none (the corners). The darkest colours (black, navy, the dark reds, greens and browns) would vanish into the site's dark surfaces, so their pictures sit on a light grey instead.
- **The picker shows every picture at one stud size**, so a 1×1 is small and a 2×8 long, each tile as wide as its picture, grouped as bricks, plates and slopes, each from the fewest studs it stands on to the most.
- **The hotbar holds only shapes**, twelve fixed slots, each picture fitted to its slot, every slot a shape drawn in the colour held, which is how the hotbar shows the colour; the picker's button comes after them, since a shape is what the picker chooses. **Every slot is a full touch target, 44 pixels wide**, so the hotbar shows as many as fit the width it has, the first in order, measured from the space itself (a narrow desktop window does the same as a phone): five on a 360-wide phone, all twelve on a desktop. The rest are still the hand's, and the picker reaches every shape; a held slot beyond those shown takes the last shown place, with its own key, so the brick in hand is always seen. The picker's button is marked with a grid of tiles, with its prompt (E, or Y on a pad) beside it.
- **The material is chosen in the picker**, beside the colours' heading: a switch of three tiles, solid, see-through and glowing, each a 2×2 brick drawn in the colour held and its material, the one held ringed in orange, with its key (T) beside it on a keyboard. The hotbar, the picker's shapes and the ghost show the material held, so it needs no other mark.

## Open questions

- **On the Xbox, after Edge's own fullscreen, a pad's highlight stops moving round the menus**, even once out of fullscreen. Recorded on the console, the page's focus still moves press by press while Edge stops sending the key presses it sent with each button before; what the screen shows was never pinned down (a highlight that doesn't move, or none), nor whether the lobby, with no world behind it, does it too. The owner plays without fullscreen.
- **The selector's size tags follow the kit's names**, which give most shapes as width by length (a 1×4) but some slopes the other way round (a 3×1); and the light grey behind the darkest colours' pictures is the plainest stand-in, for the owner to judge.

// Made by libs/icons/build.mjs from libs/icons/list.txt. Change the list, not this file.
/** The icons a card or a board can have, in the groups the picker shows. Only their names: the drawings are in icons.js and more-icons.js. */
export const ICON_GROUPS = Object.fromEntries(
  Object.entries({
    Cards:
      'board stack branch loop chain enter leave send download wireless lineage link checklist table screen pointer button slider tune range funnel gauge vitals tokens spark bell keys wave tone envelope lowpass spectrum speaker clipwave pulse',
    Nature:
      'sprout flower sun moon leaf clover tree pine trees palm rose tulip vegan wheat plant mountain peak waves drop drops flame campfire snow cloud rain storm cloud-sun cloud-moon wind tornado rainbow umbrella sunrise sunset night thermometer shell stone earth',
    Animals:
      'cat dog bird fish rabbit squirrel turtle snail rat panda bug worm shrimp paw feather bone egg birdhouse ghost',
    Food: 'cup mortar coffee teacup glass milk wine beer cocktail bottle soup pot salad sandwich pizza bread cheese meat drumstick bacon fried-egg nut bean carrot broccoli greens apple banana cherry grape citrus ice-cream lolly cake cupcake cookie donut dessert candy popcorn plate chef',
    Home: 'home bulb key bed sofa armchair chair lamp desk-lamp floor-lamp ceiling-lamp wall-lamp door stairs panes curtains bath shower toilet soap fridge microwave washer fan heater plug plugged-in broom bin shelves drawers basket flashlight fence mailbox',
    Making:
      'brush palette pencil puzzle hammer wrench screwdriver screw hexnut drill axe pickaxe shovel anvil toolbox ruler compasses scissors thread shirt paint-roller bucket spray pen dropper stamp sticky origami printer-3d layers bricks wall magnet helmet pipe knife',
    Music:
      'music piano mic volume pads guitar electric-guitar drum notes clef metronome headphones singer disc cassette boombox radio loudspeaker sound-bars megaphone tuning',
    Pictures:
      'image camera photo film clapper tv projector images places frame aperture focus crop contrast blend wand sparkles theatre ticket popper',
    Places:
      'globe webpage pin flag map compass signpost route car bus train tram bike motorbike scooter truck tractor plane helicopter balloon rocket ship sailboat kayak anchor fuel road bridge tent caravan suitcase backpack castle lighthouse church mosque temple hotel building factory shop school hospital parasol',
    People:
      'person heart smile eye ear hand people baby footprints family swim cycling speech laugh frown angry neutral mouth hands handshake give-heart fist thumbs-up muscle brain glasses incognito crown bag ribbon perfume accessible',
    Health:
      'pill pills syringe bandage stethoscope heartbeat first-aid tablets dna germ microscope flask beaker test-tube atom scale weights standing broken-heart',
    Work: 'book notebook note folder chart mail clip bookmark library graduate briefcase clipboard files newspaper scroll signature highlighter whiteboard kanban calculator pie-chart line-chart trend target trophy medal award phone inbox language lectern podium gavel',
    Time: 'clock history calendar calendar-check alarm stopwatch hourglass watch ringing repeat infinity',
    Shopping:
      'box coins money credit-card wallet piggy-bank receipt cart shopping-bag gift price-tag tags barcode qr-code package parcels container warehouse forklift',
    Tech: 'code terminal server laptop network computer pc smartphone tablet chip circuit memory usb bluetooth wifi antenna satellite dish router battery charging solar robot robot-arm drone printer database cables joystick mouse workflow fork binary braces radar face',
    Play: 'gamepad dice playing-cards chess chess-king spade club ball football soccer basketball baseball bowling skate fishing bow sword swords wizard orbit blocks roller-coaster ferris-wheel skull bomb',
    Signs:
      'star bolt check question info lock shield aim circle square triangle diamond hexagon pentagon octagon cone pyramid dot cube torus eclipse asterisk hash at ampersand percent pi sigma omega warning stop-sign forbidden verified recycle radiation biohazard lifebuoy crosshair grid shapes component galaxy telescope binoculars',
  }).map(([group, names]) => [group, names.split(' ')]),
);

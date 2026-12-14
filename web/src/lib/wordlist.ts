// Short, common, easy-to-type English words for passphrases.
// Duplicates are removed at load time; entropy is computed from the final size.
const RAW = `
able acid acorn actor adapt adult agent agree ahead aisle alarm album alert alien alley allow alpha amber angle ankle apple april apron arena argue armor army arrow atlas atom attic audio autumn avoid awake award axis
bacon badge bagel baker balance bamboo banana band banjo barn basin basket batch beach beacon bean bear beard beaver bed beef bell belt bench berry bike bingo birch bird bison blade blank blast blaze blend blink bloom blue blush board boat body bolt bonus book boost booth boots bottle bounce bowl boxer brain brake branch brass brave bread breeze brick bridge brief bright brisk broom brush bubble bucket buddy budget buffalo bugle bunny burger butter button buzz
cabin cable cactus cake camel camera camp canal candle candy canoe canvas canyon cape car cargo carpet carrot cart castle cat cedar cell chain chair chalk champ chant charm chart chase cheek cheese chef cherry chess chest chick chief chili chimney chip choir chord cider cinema circle city clam clay clerk cliff climb clock cloud clover clown coach coast cobra cocoa coconut coin comet comic coral cork corn cotton couch cougar crab craft crane crayon cream creek crisp crow crown cube cup curry curve cycle
daisy dance dawn deer delta denim depot desert desk dial diary dice diner dingo dish diver dock dolphin dome donkey door dove dragon drama dream dress drift drill drum duck dune dust
eagle earth easel echo eclipse eight elbow elder elephant elk ember emerald empire energy engine enjoy envoy epic equal escape essay ever exam exit expert
fable fabric falcon fancy farm feast feather fence ferry fiber field fiesta figure film finch fire fish flag flame flask fleet flint float flock flood flour flute focus foam forest fork fossil fox frame fresh frog frost fruit fudge funny
galaxy garden garlic gate gecko gem genie giant ginger giraffe glacier glass globe glove glow goat gold golf goose gorilla grain grape graph grass gravy green grid grill guard guest guitar gull
habit hammer hamster harbor harp hawk hazel heart helmet herb hero heron hiking hill hippo hobby honey hood hook horizon horse hotel house hunter hut
igloo image index indigo ink inlet input iris iron island ivory ivy
jacket jaguar jam jazz jeans jelly jewel jigsaw jockey jolly journal judge juice jumbo jungle
kayak kettle key kiosk kite kitten kiwi knight koala
ladder lake lamp lantern laptop laser lava lawn layer leaf lemon lens leopard letter level lily lime linen lion lizard llama lobster locket lodge logic lotus lucky lunar lunch
magnet mango maple marble market mask meadow medal melon mentor mercury metal meteor milk mint mirror mixer model monkey moon moose mosaic motor mouse mud muffin mural museum music
napkin nectar needle nest net nickel night ninja noble noodle north novel nugget nut
oak oasis ocean octopus olive omega onion opal opera orange orbit orchid otter oven owl oxygen oyster
paddle palace palm panda paper parade parrot party pasta peach peanut pearl pebble pecan pelican pencil pepper piano pickle pilot pine pirate pixel pizza planet plaza plum pocket poem polar pony popcorn poppy portal potato prism pulse pump puppy puzzle pyramid
quail quartz queen quest quick quiet quilt quiz
rabbit raccoon radar radio raft rain ranch raven razor recipe reef relay remote rhino ribbon rice ridge rings river road robin robot rocket rodeo roof rose royal ruby rug ruler
saddle safari saga salad salmon salt sand satin sauce scarf school scout season seed shadow shark sheep shell shield ship shore silk silver siren sketch skate sky sled slope smile snack snail snake sock sofa solar sonic soup space spark spider spice spoon spring square squid stable stage star steam stone storm story stove straw stream sugar summit sun surf swan sweater syrup
table tablet taco tail tango target taxi teapot tempo tennis tent thunder ticket tiger timber toast token tomato tonic topaz torch tower toy track tractor trail train tree trophy truck trumpet tulip tuna tunnel turtle tutor twig
umbrella unicorn union unit urban
valley vanilla vapor vase velvet venus vest violet violin visor vivid volcano voyage
wafer wagon walnut walrus wand wave wheat whale wheel whistle willow window winter wizard wolf wonder wool
yacht yard yeti yogurt yolk
zebra zenith zero zigzag zinc zipper zone zoom
`;

export const WORDS: string[] = Array.from(new Set(RAW.split(/\s+/).filter((w) => w.length >= 3)));

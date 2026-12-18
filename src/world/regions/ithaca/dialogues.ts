// What the people of Ithaca say. Data only: nodes, lines (the first whose
// condition holds, or rotating rumours), and replies with conditions and
// actions. No model writes any of it; nothing is generated at run time.
//
// Every reply does something: it opens a stall or the shipyard, gives the
// allowance, sets a flag the objective or a later conversation reads, saves,
// rests, shows the map or the controls, starts a challenge, sails, or ends
// the conversation. Lore replies record that the story was heard (a flag),
// which changes what the speaker says next time.

import type { DialogueProfile } from "../../../systems/dialogue/dialogue.ts";
import { WORLD } from "../../../lib/lore/names.ts";

const bye = { id: "bye", text: "Farewell.", next: null } as const;

export const DOROS: DialogueProfile = {
  npc: "doros",
  name: "Doros",
  role: "Fisherman of the harbour",
  entry: [
    { node: "first", when: { notFlag: "met:doros" } },
    { node: "again" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "call",
      lines: [{ text: "Another one off the passage boat, and walking like the deck is still under you. Welcome to Saltspire, stranger. I'm Doros. I fish, I mend, and I know who comes and goes." }],
      replies: [
        { id: "where", text: "Where am I, exactly?", actions: [{ do: "flag", flag: "met:doros" }, { do: "flag", flag: "lore:harbour" }], next: "harbour" },
        { id: "work", text: "Where can I find work, or coin?", actions: [{ do: "flag", flag: "met:doros" }], next: "coin" },
        { id: "map", text: "Show me the lay of the town.", actions: [{ do: "flag", flag: "met:doros" }, { do: "map" }], next: null },
        { id: "bye", text: "I'll find my own way.", actions: [{ do: "flag", flag: "met:doros" }], next: null },
      ],
    },
    harbour: {
      id: "harbour",
      lines: [{ text: "The Grand Harbor. Quay, mole, two piers, and every ship that still dares the western sea. Up the great stair is the agora, where the stalls are. Above that the houses climb the hill to the old Veilkeeper shrine. Shipwrights are east, past the warehouses. The Wandering Sailor is west, if you want a bench and a rumour." }],
      replies: [
        { id: "coin", text: "And coin?", next: "coin" },
        { id: "map", text: "Mark it on my map.", actions: [{ do: "map" }], next: null },
        { id: "boat", text: "Can the passage boat take me back?", actions: [{ do: "flag", flag: "lore:passage" }], next: "passage" },
        bye,
      ],
    },
    coin: {
      id: "coin",
      lines: [{ text: "Thalia keeps the big stall in the agora. She has a habit of welcoming castaways with a purse. Don't tell her I told you. After that it's buying low on the quay and selling high up the hill, like everyone else." }],
      replies: [
        { id: "thalia", text: "I'll find Thalia.", actions: [{ do: "flag", flag: "lead:thalia" }], next: null },
        { id: "where", text: "Tell me about the harbour first.", actions: [{ do: "flag", flag: "lore:harbour" }], next: "harbour" },
        bye,
      ],
    },
    passage: {
      id: "passage",
      lines: [{ text: "She's tied up at the end of the mole. Old Kreon sails her to the shore you washed up on whenever someone asks. It costs nothing. Nobody pays to go back to a wreck." }],
      replies: [
        { id: "ok", text: "Good to know.", next: "again" },
        bye,
      ],
    },
    again: {
      id: "again",
      gesture: "talk",
      lines: [
        { text: "Still on your feet? Good. The sea is calm today. That makes me nervous.", when: { flag: "ship:inspected" } },
        { text: "Found your way about? The agora is up the great stair, and Nestor's yard is east along the quay." },
      ],
      replies: [
        { id: "rumour", text: "Heard anything on the water?", cooldown: 90, actions: [{ do: "flag", flag: "rumour:doros" }], next: "rumours" },
        { id: "map", text: "Show me the town again.", actions: [{ do: "map" }], next: null },
        { id: "sail", text: "Ask Kreon to sail me back to the shore.", actions: [{ do: "travel", region: "forgotten-shore" }], next: null },
        bye,
      ],
    },
    rumours: {
      id: "rumours",
      cycle: true,
      lines: [
        { text: "A boat came in from the south with half her crew grinning at nothing. They'd eaten some flower on a beach. The other half had to tie them to the benches to bring them home." },
        { text: "Fishermen won't go past the black headland anymore. They say a shepherd lives in the caves there, as tall as the mast, and he doesn't like visitors." },
        { text: "The crates on the quay marked for Vitrine have sat there three weeks. No captain will take them. Nobody says why." },
      ],
      replies: [
        { id: "more", text: "Anything else?", next: "again" },
        bye,
      ],
    },
  },
};

export const THALIA: DialogueProfile = {
  npc: "thalia",
  name: "Thalia",
  role: "Merchant of the agora",
  entry: [
    { node: "first", when: { notFlag: "met:thalia" } },
    { node: "stall" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "talk",
      lines: [{ text: "You're the one Doros was shouting about. Salt still in your hair. Thalia. This stall has fed and fitted every crew on the island since my mother's time. Sit a moment, before you buy anything foolish." }],
      replies: [
        { id: "market", text: "How does the market work here?", actions: [{ do: "flag", flag: "met:thalia" }, { do: "flag", flag: "lore:market" }], next: "market" },
        { id: "help", text: "I have nothing. Can you help me?", actions: [{ do: "flag", flag: "met:thalia" }], next: "welcome" },
        { id: "buy", text: "Show me what you sell.", actions: [{ do: "flag", flag: "met:thalia" }, { do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        { id: "bye", text: "Another time.", actions: [{ do: "flag", flag: "met:thalia" }], next: null },
      ],
    },
    welcome: {
      id: "welcome",
      lines: [
        { text: "Saltspire looks after the ones the sea sends back. It's an old custom and a good one. Here: a hundred drachmae to start. Spend it on food before pride.", when: { welcome: false } },
        { text: "I already gave you the welcome purse. The custom is generous. It isn't foolish." },
      ],
      replies: [
        { id: "take", text: "Thank you. I won't forget it.", when: { welcome: false }, actions: [{ do: "welcome" }], next: "after-welcome" },
        { id: "buy", text: "Then show me your goods.", when: { welcome: true }, actions: [{ do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        bye,
      ],
    },
    "after-welcome": {
      id: "after-welcome",
      gesture: "yes",
      lines: [{ text: "Rations first. Then herbs for the cuts you're pretending not to have. And when you can afford it, go and see Nestor about that ship of yours." }],
      replies: [
        { id: "buy", text: "Let me see the stall.", actions: [{ do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        { id: "sell", text: "I have things to sell.", actions: [{ do: "shop", merchant: "thalia", tab: "sell" }], next: null },
        bye,
      ],
    },
    market: {
      id: "market",
      lines: [{ text: "Every stall buys and sells. We sell at the posted price and buy back at less. That's the margin that feeds my children. Stocks run low and fill again through the day. Phaedra has the herbs and honey. Kastor has timber, bronze and rope for ships. I keep a bit of everything." }],
      replies: [
        { id: "help", text: "I arrived with nothing.", when: { welcome: false }, next: "welcome" },
        { id: "people", text: "Who should I know in town?", actions: [{ do: "flag", flag: "lore:people" }], next: "people" },
        { id: "buy", text: "Show me your stall.", actions: [{ do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        bye,
      ],
    },
    people: {
      id: "people",
      lines: [{ text: "Nestor builds ships and judges men by their knots. Kallista keeps the shrine fire on the hill and talks to strangers more kindly than to us. Leon trains the young ones at the grounds above the yard. Andros pours the wine at the Sailor and hears everything twice." }],
      replies: [
        { id: "market", text: "And the market?", next: "market" },
        { id: "buy", text: "Let me trade.", actions: [{ do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        bye,
      ],
    },
    stall: {
      id: "stall",
      gesture: "talk",
      lines: [
        { text: "Back again. The figs came in this morning, and the lanterns from the potters' quarter.", when: { flag: "bought:any" } },
        { text: "You haven't bought a thing yet. Rations, at least. The sea doesn't feed you." },
      ],
      replies: [
        { id: "buy", text: "I'd like to buy.", actions: [{ do: "shop", merchant: "thalia", tab: "buy" }], next: null },
        { id: "sell", text: "I'd like to sell.", actions: [{ do: "shop", merchant: "thalia", tab: "sell" }], next: null },
        { id: "help", text: "About that welcome purse...", when: { welcome: false }, next: "welcome" },
        { id: "people", text: "Who's who in Saltspire?", actions: [{ do: "flag", flag: "lore:people" }], next: "people" },
        bye,
      ],
    },
  },
};

export const NESTOR: DialogueProfile = {
  npc: "nestor",
  name: "Nestor",
  role: "Master shipwright",
  entry: [
    { node: "first", when: { notFlag: "met:nestor" } },
    { node: "again" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "fold_arms",
      lines: [{ text: "The sea does not forgive an unprepared captain. Let me see your vessel." }],
      replies: [
        { id: "inspect", text: "Inspect my ship.", actions: [{ do: "flag", flag: "met:nestor" }, { do: "inspect-ship" }], next: null },
        { id: "upgrades", text: "What upgrades do you offer?", actions: [{ do: "flag", flag: "met:nestor" }, { do: "shipyard" }], next: null },
        { id: "ithaca", text: "Tell me about Saltspire.", actions: [{ do: "flag", flag: "met:nestor" }, { do: "flag", flag: "lore:ithaca" }], next: "ithaca" },
        { id: "bye", text: "Farewell.", actions: [{ do: "flag", flag: "met:nestor" }], next: null },
      ],
    },
    ithaca: {
      id: "ithaca",
      lines: [{ text: "A rock in the sea with more harbour than field. We grow olives where we can and ships where we can't. Twelve ships left here once for a war across the water. The mural in the stoa shows them going. It doesn't show them coming back, because none did. Not yet. We still build as if they will." }],
      replies: [
        { id: "inspect", text: "Then look at mine.", actions: [{ do: "inspect-ship" }], next: null },
        { id: "upgrades", text: "What can you do for her?", actions: [{ do: "shipyard" }], next: null },
        bye,
      ],
    },
    again: {
      id: "again",
      gesture: "talk",
      lines: [
        { text: "She sits better in the water now. Don't let it go to your head.", when: { anyFlag: ["ship:upgraded"] } },
        { text: "Your ship's at the Long Pier, still leaking, still yours. What do you want done?" },
      ],
      replies: [
        { id: "inspect", text: "Inspect my ship.", actions: [{ do: "inspect-ship" }], next: null },
        { id: "upgrades", text: "What upgrades do you offer?", actions: [{ do: "shipyard" }], next: null },
        { id: "ithaca", text: "Tell me about Saltspire.", actions: [{ do: "flag", flag: "lore:ithaca" }], next: "ithaca" },
        { id: "timber", text: "Where do I get timber and bronze?", actions: [{ do: "flag", flag: "lead:kastor" }], next: "kastor" },
        bye,
      ],
    },
    kastor: {
      id: "kastor",
      lines: [{ text: "Kastor, in the agora, under the blue awning. He'll overcharge you and swear by his grandmother that he isn't. His timber is honest, though. You won't need it for my work: I use my own. But a captain keeps spares." }],
      replies: [
        { id: "upgrades", text: "Show me your work instead.", actions: [{ do: "shipyard" }], next: null },
        bye,
      ],
    },
  },
};

export const KALLISTA: DialogueProfile = {
  npc: "kallista",
  name: "Kallista",
  role: "Keeper of the shrine",
  entry: [
    { node: "first", when: { notFlag: "met:kallista" } },
    { node: "again" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "talk",
      lines: [{ text: "You climbed all those steps with that much salt in your bones? The old stones notice effort. I'm Kallista. I keep the shrine fire, and I listen to the ones the sea delivers." }],
      replies: [
        { id: "athena", text: "Tell me about this shrine.", actions: [{ do: "flag", flag: "met:kallista" }, { do: "flag", flag: "lore:temple" }], next: "temple" },
        { id: "oracle", text: "Is there anyone who can tell me what comes next?", actions: [{ do: "flag", flag: "met:kallista" }, { do: "flag", flag: "lore:oracle" }], next: "oracle" },
        { id: "bye", text: "I only came to look.", actions: [{ do: "flag", flag: "met:kallista" }], next: null },
      ],
    },
    temple: {
      id: "temple",
      lines: [{ text: `The Veilkeepers built it, before ${WORLD.catastrophe}, when the harbour was half its size. Look at the frieze by the stair: one land, a crack of light, then eight islands inside a ring of storm. Nobody remembers why they did it. That's why we keep the fire: so someone is watching the edge.` }],
      replies: [
        { id: "oracle", text: "And the future? Can anyone read it?", actions: [{ do: "flag", flag: "lore:oracle" }], next: "oracle" },
        { id: "owl", text: "Why the closed eye?", actions: [{ do: "flag", flag: "lore:owl" }], next: "owl" },
        bye,
      ],
    },
    owl: {
      id: "owl",
      lines: [{ text: "The Veilkeepers' sign: a horizon over a closed eye. The fishermen say it means let it sleep, and leave a shell before a long trip. You'll see them in the shrine, east of the steps." }],
      replies: [
        { id: "oracle", text: "Tell me about the future.", actions: [{ do: "flag", flag: "lore:oracle" }], next: "oracle" },
        bye,
      ],
    },
    oracle: {
      id: "oracle",
      lines: [{ text: "Nobody here reads the future, and I'd distrust anyone who claimed to. The sea tells you what comes next, one wave at a time. Watch the weather, keep your crew close, and listen when the old sailors talk." }],
      replies: [bye],
    },
    again: {
      id: "again",
      gesture: "talk",
      lines: [
        { text: "The fire's steady today. A good sign, or just good wood." },
      ],
      replies: [
        { id: "temple", text: "Tell me about the shrine again.", actions: [{ do: "flag", flag: "lore:temple" }], next: "temple" },
        { id: "blessing", text: "Any word for a sailor?", cooldown: 120, actions: [{ do: "flag", flag: "rumour:kallista" }], next: "saying" },
        bye,
      ],
    },
    saying: {
      id: "saying",
      cycle: true,
      lines: [
        { text: "Count your crew before you leave a beach. Count them again when you board." },
        { text: "If an island is too welcoming, ask what it wants from you." },
        { text: "The way home is never the way you came. Remember that, and you'll suffer less." },
      ],
      replies: [
        { id: "thanks", text: "I'll remember.", next: "again" },
        bye,
      ],
    },
  },
};

export const LEON: DialogueProfile = {
  npc: "leon",
  name: "Leon",
  role: "Master of the training grounds",
  entry: [
    { node: "first", when: { notFlag: "met:leon" } },
    { node: "done", when: { flag: "training:all" } },
    { node: "again" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "fold_arms",
      lines: [{ text: "Shoulders back. Feet under you. You've been at sea and you move like it. I'm Leon. Here the young ones learn to run, climb and fall without breaking. You can too, if you listen." }],
      replies: [
        { id: "train", text: "Teach me.", actions: [{ do: "flag", flag: "met:leon" }], next: "drills" },
        { id: "controls", text: "Remind me how I move.", actions: [{ do: "flag", flag: "met:leon" }, { do: "controls" }], next: null },
        { id: "trials", text: "Are there harder tests than this?", actions: [{ do: "flag", flag: "met:leon" }], next: "trials" },
        { id: "bye", text: "Another time.", actions: [{ do: "flag", flag: "met:leon" }], next: null },
      ],
    },
    drills: {
      id: "drills",
      lines: [{ text: "Three drills. Climb the ramp and stand on the platform. Clear the hurdle by the north fence. Then run the four gates in order, blue, red, blue, red, before your breath gives out. Pick one." }],
      replies: [
        { id: "marker", text: "The platform.", when: { notFlag: "training:marker" }, disabledHint: "Done.", actions: [{ do: "training", challenge: "marker" }], next: null },
        { id: "hurdle", text: "The hurdle.", when: { notFlag: "training:hurdle" }, disabledHint: "Done.", actions: [{ do: "training", challenge: "hurdle" }], next: null },
        { id: "sprint", text: "The gates.", actions: [{ do: "training", challenge: "sprint" }], next: null },
        { id: "back", text: "Something else.", next: "again" },
      ],
    },
    trials: {
      id: "trials",
      lines: [{ text: "Harder? Ask the sailors who came back from the far islands. Giants in the dark, choirs on the water, whirlpools. They practise those trials in the old arcade hall. Go if you like. You'll come back humbler." }],
      replies: [
        { id: "go", text: "Take me to the trials.", actions: [{ do: "flag", flag: "visited:trials" }, { do: "arcade", view: "trials" }], next: null },
        { id: "drills", text: "I'll start with your drills.", next: "drills" },
        bye,
      ],
    },
    again: {
      id: "again",
      gesture: "talk",
      lines: [
        { text: "Two of three. Finish it.", when: { anyFlag: ["training:marker", "training:hurdle", "training:sprint"] } },
        { text: "Back to work? The drills are where you left them." },
      ],
      replies: [
        { id: "drills", text: "Set me a drill.", next: "drills" },
        { id: "controls", text: "Show me the controls.", actions: [{ do: "controls" }], next: null },
        { id: "trials", text: "Tell me about the trials.", next: "trials" },
        bye,
      ],
    },
    done: {
      id: "done",
      gesture: "yes",
      lines: [{ text: "Platform, hurdle, gates. You move like someone who means to get home now. Good. Run them again whenever you like. Or go and test yourself in the trials." }],
      replies: [
        { id: "sprint", text: "Again: the gates.", actions: [{ do: "training", challenge: "sprint" }], next: null },
        { id: "go", text: "Take me to the trials.", actions: [{ do: "flag", flag: "visited:trials" }, { do: "arcade", view: "trials" }], next: null },
        bye,
      ],
    },
  },
};

export const ANDROS: DialogueProfile = {
  npc: "andros",
  name: "Andros",
  role: "Keeper of The Wandering Sailor",
  entry: [
    { node: "first", when: { notFlag: "met:andros" } },
    { node: "again" },
  ],
  nodes: {
    first: {
      id: "first",
      gesture: "talk",
      lines: [{ text: "Come in, come in, mind the dog, there isn't a dog. Andros. This is The Wandering Sailor. Bench, fire, watered wine, and more stories than a poet could sell. Sit." }],
      replies: [
        { id: "rest", text: "I need to rest.", actions: [{ do: "flag", flag: "met:andros" }, { do: "rest" }], next: "rested" },
        { id: "rumour", text: "What's the talk tonight?", cooldown: 60, actions: [{ do: "flag", flag: "met:andros" }, { do: "flag", flag: "rumour:andros" }], next: "rumours" },
        { id: "bye", text: "Just looking.", actions: [{ do: "flag", flag: "met:andros" }], next: null },
      ],
    },
    again: {
      id: "again",
      gesture: "talk",
      lines: [{ text: "The traveller returns! The fire's warm and the bench remembers you." }],
      replies: [
        { id: "rest", text: "A bench by the fire. Let me rest.", actions: [{ do: "rest" }], next: "rested" },
        { id: "save", text: "Keep my place here (save the journey).", actions: [{ do: "save" }], next: "saved" },
        { id: "rumour", text: "Any rumours?", cooldown: 60, actions: [{ do: "flag", flag: "rumour:andros" }], next: "rumours" },
        bye,
      ],
    },
    rested: {
      id: "rested",
      gesture: "yes",
      lines: [{ text: "There. Colour back in your face. I've written your name on the slate, so if the sea takes you, we'll know where you last slept." }],
      replies: [
        { id: "rumour", text: "Any rumours while I'm here?", cooldown: 60, actions: [{ do: "flag", flag: "rumour:andros" }], next: "rumours" },
        bye,
      ],
    },
    saved: {
      id: "saved",
      lines: [{ text: "Your name's on the slate. Wherever you wander, you'll be expected back here." }],
      replies: [
        { id: "rest", text: "Then I'll rest a while too.", actions: [{ do: "rest" }], next: "rested" },
        bye,
      ],
    },
    rumours: {
      id: "rumours",
      cycle: true,
      lines: [
        { text: "See that scratch on the east wall? A sailor wrote it after the Somnar coast. He couldn't remember his wife's name but he remembered the taste. Sat there till spring." },
        { text: "Merchant from Vitrine swore there's an alchemist there who'll mend any castaway's ship for nothing. Then again, he swore he'd pay his tab." },
        { text: "Leon's put a hurdle on the training ground that nobody's cleared in a week. Says it builds character. I say it builds bruises." },
        { text: "Thalia's lantern stock came in from the potters' quarter. Good for the dark, and the dark's longer than you'd think out past the headland." },
      ],
      replies: [
        { id: "more", text: "Tell me another.", cooldown: 30, actions: [{ do: "flag", flag: "rumour:andros-more" }], next: "rumours" },
        { id: "back", text: "Thanks, Andros.", next: "again" },
        bye,
      ],
    },
  },
};

export const PHAEDRA: DialogueProfile = {
  npc: "phaedra",
  name: "Phaedra",
  role: "Herbalist",
  entry: [{ node: "stall" }],
  nodes: {
    stall: {
      id: "stall",
      gesture: "talk",
      lines: [
        { text: "Thyme honey for the throat, herbs for the cuts, salt for the fish. And sense, for free, if you'll take it." },
      ],
      replies: [
        { id: "buy", text: "Let me see your herbs.", actions: [{ do: "flag", flag: "met:phaedra" }, { do: "shop", merchant: "phaedra", tab: "buy" }], next: null },
        { id: "sell", text: "Will you buy from me?", actions: [{ do: "flag", flag: "met:phaedra" }, { do: "shop", merchant: "phaedra", tab: "sell" }], next: null },
        bye,
      ],
    },
  },
};

export const KASTOR: DialogueProfile = {
  npc: "kastor",
  name: "Kastor",
  role: "Ship's chandler",
  entry: [{ node: "stall" }],
  nodes: {
    stall: {
      id: "stall",
      gesture: "talk",
      lines: [
        { text: "Cedar from the mainland, bronze from the smiths, rope that's never snapped. My grandmother's word on it, may she rest." },
      ],
      replies: [
        { id: "buy", text: "Show me your stock.", actions: [{ do: "flag", flag: "met:kastor" }, { do: "shop", merchant: "kastor", tab: "buy" }], next: null },
        { id: "sell", text: "I have goods to sell.", actions: [{ do: "flag", flag: "met:kastor" }, { do: "shop", merchant: "kastor", tab: "sell" }], next: null },
        bye,
      ],
    },
  },
};

export const DIALOGUES: Readonly<Record<string, DialogueProfile>> = {
  doros: DOROS,
  thalia: THALIA,
  nestor: NESTOR,
  kallista: KALLISTA,
  leon: LEON,
  andros: ANDROS,
  phaedra: PHAEDRA,
  kastor: KASTOR,
};

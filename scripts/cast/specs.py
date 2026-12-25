"""The cast of the crossing films: who they are and what they wear.

Heights are metres, sole to crown. MPFB macros run 0-1 (age 0.5 is about 25,
1.0 is old). Targets are MPFB detail targets and their weights."""

A = "{assets}"  # the unpacked makehuman_system_assets folder


def _sym(name, w):
    return {f"l-{name}": w, f"r-{name}": w}


CAST = {
    "kael": {
        "height": 1.83,
        "macro": {"gender": 1.0, "age": 0.56, "muscle": 0.72, "weight": 0.5, "proportions": 0.72, "height": 0.62},
        "race": {"caucasian": 0.78, "asian": 0.07, "african": 0.15},
        "targets": {"chin-bones-incr": 0.55, "chin-prominent-incr": 0.3, "chin-width-incr": 0.2, "head-square": 0.35,
                    "nose-hump-incr": 0.22, "nose-width2-decr": 0.1, **_sym("cheek-bones-incr", 0.45),
                    **_sym("cheek-volume-decr", 0.4), "eyebrows-trans-down": 0.35, "torso-vshape-incr": 0.45,
                    "torso-muscle-pectoral-incr": 0.25, "neck-scale-horiz-incr": 0.3, "mouth-lowerlip-volume-decr": 0.1,
                    **_sym("eye-height2-decr", 0.15), "eyebrows-angle-down": 0.3, "mouth-angles-up": 0.08},
        "brows": A + "/eyebrows/eyebrow009/eyebrow009.mhclo",
        "brow_tone": (0.34, 0.28, 0.25),
        "lashes": 1,
        "skin": A + "/skins/middleage_caucasian_male/middleage_lightskinned_male_diffuse.png",
        "eye_texture": A + "/eyes/materials/brownlight_eye.png",
        "eye_tone": (0.8, 0.8, 0.62),
        "texture": 2048,
        "subdivide": True,
        "paint": {"tone": (0.77, 0.64, 0.54), "beard": 0.86, "scar": True, "weathered": 0.55, "freckles": 0.5, "lips": (0.86, 0.8, 0.8),
                  "hair_colour": (0.09, 0.06, 0.045)},
        "hair_colour": "#231710",
        "hair": [("swept_back", {"count": 1500, "volume": 0.031, "tail_length": 0.21, "tail_cards": 170, "wave": 0.009})],
        "beard": {"colour": "#281c14", "count": 2600, "length": 0.011, "moustache": 380, "chin_extra": 0.6},
    },
}


def _skin(folder, file):
    return f"{A}/skins/{folder}/{file}"


def _crew(height, gender, age, muscle, weight, race, skin, eye, brows, targets=None, **extra):
    """One of the crew: a body from MPFB macros with its face sculpt, skin and look."""
    spec = {
        "height": height,
        "macro": {"gender": gender, "age": age, "muscle": muscle, "weight": weight, "proportions": 0.6, "height": 0.5},
        "race": race,
        "targets": targets or {},
        "brows": A + f"/eyebrows/eyebrow{brows:03d}/eyebrow{brows:03d}.mhclo",
        "brow_tone": (0.5, 0.44, 0.4),
        "lashes": 1 if gender > 0.5 else 3,
        "skin": skin,
        "eye_texture": A + f"/eyes/materials/{eye}.png",
        "texture": 1024,
    }
    spec.update(extra)
    return spec


CAUCASIAN = {"caucasian": 1.0, "asian": 0.0, "african": 0.0}


def _race(caucasian, asian, african):
    return {"caucasian": caucasian, "asian": asian, "african": african}


CAST.update({
    # The old helmsman: white hair to the shoulders, a full white beard, weathered.
    "helmsman": _crew(1.74, 1.0, 0.93, 0.55, 0.52, _race(0.75, 0.0, 0.25), _skin("old_caucasian_male", "old_lightskinned_male_diffuse.png"),
                      "grey_eye", 8, {"nose-hump-incr": 0.45, "chin-width-incr": 0.1, **_sym("cheek-volume-decr", 0.5), "forehead-scale-vert-incr": 0.2},
                      paint={"tone": (0.83, 0.68, 0.56), "age": 0.85, "weathered": 1.0, "beard": 0.4, "beard_colour": (0.62, 0.6, 0.56),
                             "hair_colour": (0.55, 0.52, 0.47)},
                      brow_tone=(2.1, 2.05, 1.95), brow_grey=True, hair_colour="#c9c2b4",
                      hair=[("long_wavy", {"count": 560, "length": 0.11, "wave": 0.009, "width": 0.015})],
                      beard={"colour": "#d6d0c3", "count": 1000, "length": 0.045, "moustache": 220, "gravity": 0.028, "chin_extra": 1.0, "curl": 0.0035, "width": 0.007}),
    # The strongest oar: very broad, black curls and a full beard.
    "oarsman": _crew(1.93, 1.0, 0.6, 1.0, 0.72, _race(0.6, 0.15, 0.25), _skin("middleage_caucasian_male", "middleage_lightskinned_male_diffuse.png"),
                     "brown_eye", 9, {"head-square": 0.6, "chin-width-incr": 0.5, "neck-scale-horiz-incr": 0.8, "torso-vshape-incr": 0.6,
                                      "torso-muscle-pectoral-incr": 0.8, "torso-muscle-dorsi-incr": 0.7, **_sym("upperarm-muscle-incr", 0.8),
                                      **_sym("lowerarm-muscle-incr", 0.7), "nose-width3-incr": 0.3},
                     paint={"tone": (0.76, 0.6, 0.49), "weathered": 0.8, "beard": 0.9},
                     hair_colour="#2a1f17",
                     hair=[("curls", {"count": 640, "length": 0.045, "radius": 0.0065, "lift": 0.012, "turns": 0.95, "width": 0.011, "segments": 6})],
                     beard={"colour": "#271d15", "count": 1100, "length": 0.028, "moustache": 280, "chin_extra": 0.8, "curl": 0.0035, "gravity": 0.008,
                            "width": 0.0075}),
    # A rower with a long plait and strong shoulders.
    "oarswoman": _crew(1.72, 0.0, 0.56, 0.85, 0.5, _race(0.2, 0.1, 0.7), _skin("young_african_female", "young_darkskinned_female_diffuse.png"),
                       "brown_eye", 4, {"chin-bones-incr": 0.2, **_sym("cheek-bones-incr", 0.4), **_sym("upperarm-muscle-incr", 0.5),
                                        **_sym("lowerarm-muscle-incr", 0.4)},
                       paint={"tone": (0.92, 0.84, 0.8), "weathered": 0.4, "lips": (0.86, 0.72, 0.72), "hair_colour": (0.05, 0.035, 0.03)},
                       hair_colour="#1f1712",
                       hair=[("swept_back", {"count": 450, "volume": 0.016, "tail": False, "wave": 0.004, "width": 0.0125}),
                             ("braid", {"side": 1, "length": 0.26})]),
    # An older rower, bald on top, a short grey beard and a leather vest.
    "veteran": _crew(1.79, 1.0, 0.78, 0.7, 0.62, _race(0.15, 0.8, 0.05), _skin("middleage_asian_male", "middleage_lightskinned_male_diffuse2.png"),
                     "brown_eye", 3, {"head-round": 0.4, "nose-width3-incr": 0.25, **_sym("cheek-bones-incr", 0.3), "neck-scale-horiz-incr": 0.4},
                     paint={"tone": (0.82, 0.68, 0.55), "weathered": 0.7, "age": 0.4, "beard": 0.7, "beard_colour": (0.3, 0.28, 0.26),
                            "scalp": "sides", "hair_colour": (0.32, 0.3, 0.28)},
                     hair_colour="#6e6a64",
                     hair=[("short_crop", {"count": 1100, "length": 0.019, "curl": 0.0022, "lift": 0.0015, "bald_crown": True, "width": 0.0072})],
                     beard={"colour": "#8a857c", "count": 1150, "length": 0.013, "moustache": 240, "width": 0.0052}),
    # A young hand, short curls.
    "youth": _crew(1.74, 1.0, 0.485, 0.55, 0.4, _race(0.3, 0.05, 0.65), _skin("young_african_male", "young_darkskinned_male_diffuse.png"),
                   "brown_eye", 2, {"head-oval": 0.3, "mouth-angles-up": 0.3},
                   paint={"tone": (0.95, 0.88, 0.82), "weathered": 0.3, "hair_colour": (0.05, 0.035, 0.028), "beard": 0.18},
                   hair_colour="#22180f",
                   hair=[("curls", {"count": 650, "length": 0.022, "radius": 0.004, "lift": 0.005, "turns": 0.8, "width": 0.011, "segments": 5})]),
    # The lookout: slight and quick, a mop of dark curls.
    "lookout": _crew(1.78, 1.0, 0.49, 0.4, 0.3, _race(0.85, 0.05, 0.1), _skin("young_caucasian_male", "young_lightskinned_male_diffuse.png"),
                     "green_eye", 2, {"head-oval": 0.4, **_sym("cheek-volume-decr", 0.3), "neck-scale-vert-incr": 0.3, "nose-hump-incr": 0.15},
                     paint={"tone": (0.84, 0.7, 0.6), "weathered": 0.45, "freckles": 0.8, "beard": 0.1},
                     hair_colour="#241a13",
                     hair=[("curls", {"count": 700, "length": 0.07, "radius": 0.009, "lift": 0.02, "turns": 1.05, "width": 0.011})]),
    # The rope handler: lean, salt-and-pepper hair knotted back, a grey beard.
    "rigger": _crew(1.80, 1.0, 0.74, 0.65, 0.38, _race(0.6, 0.05, 0.35), _skin("middleage_caucasian_male", "middleage_lightskinned_male_diffuse.png"),
                    "brownlight_eye", 8, {"nose-hump-incr": 0.35, **_sym("cheek-volume-decr", 0.6), **_sym("cheek-bones-incr", 0.4), "chin-prominent-incr": 0.2},
                    paint={"tone": (0.75, 0.6, 0.5), "weathered": 1.0, "age": 0.45, "beard": 0.6, "beard_colour": (0.3, 0.28, 0.25)},
                    hair_colour="#4f4a43",
                    hair=[("swept_back", {"count": 560, "volume": 0.02, "tail": False, "wave": 0.006, "width": 0.012}), ("bun", {"radius": 0.032})],
                    beard={"colour": "#8d877d", "count": 950, "length": 0.022, "moustache": 220, "chin_extra": 0.8, "width": 0.0068}),
    # The navigator: dark hair plaited with brass, a blue wrap over cream.
    "navigator": _crew(1.69, 0.0, 0.62, 0.55, 0.42, _race(0.55, 0.2, 0.25), _skin("young_caucasian_female", "young_lightskinned_female_diffuse.png"),
                       "brownlight_eye", 4, {"nose-hump-incr": 0.2, **_sym("cheek-bones-incr", 0.45), "chin-prominent-incr": 0.1},
                       paint={"tone": (0.83, 0.68, 0.57), "weathered": 0.3, "lips": (0.88, 0.7, 0.68), "hair_colour": (0.07, 0.045, 0.03)},
                       hair_colour="#1f1712",
                       hair=[("swept_back", {"count": 620, "volume": 0.024, "tail_length": 0.26, "tail_cards": 110, "wave": 0.009, "width": 0.0115}),
                             ("braid", {"side": -1, "length": 0.22, "radius": 0.0105})]),
    # The cook and deckhand: short, round and cheerful, under a blue scarf.
    "cook": _crew(1.62, 1.0, 0.66, 0.45, 1.0, _race(0.95, 0.0, 0.05), _skin("middleage_caucasian_male", "middleage_lightskinned_male_diffuse.png"),
                  "blue_eye", 1, {"head-round": 0.7, **_sym("cheek-volume-incr", 0.6), "nose-width3-incr": 0.35, "mouth-angles-up": 0.6,
                                  "stomach-pregnant-incr": 0.9, "measure-waist-circ-incr": 1.0, "measure-hips-circ-incr": 0.6,
                                  "torso-scale-depth-incr": 0.7, "torso-scale-horiz-incr": 0.45, "neck-scale-horiz-incr": 0.7},
                  fringe=False, belly=0.085,
                  paint={"tone": (0.86, 0.68, 0.58), "weathered": 0.85, "freckles": 0.4, "beard": 0.85},
                  hair_colour="#3a2516",
                  hair=[("short_crop", {"count": 450, "length": 0.017, "curl": 0.004, "raise_front": 0.02, "lift": 0.0015})],
                  beard={"colour": "#4a2f1c", "count": 1500, "length": 0.024, "moustache": 300, "chin_extra": 0.5, "curl": 0.003}),
})


CAST.update({
    # Vessaline, the Glass Alchemist: tall and gaunt, black hair gone silver in streaks and pinned up with
    # glass, dye to the elbows. The Glass Conservatory's hunter, so her face is built for a close look.
    "vessaline": _crew(1.84, 0.0, 0.8, 0.42, 0.3, _race(0.8, 0.05, 0.15), _skin("middleage_caucasian_female", "middleage_lightskinned_female_diffuse.png"),
                       "ice_eye", 4, {**_sym("cheek-volume-decr", 0.9), **_sym("cheek-bones-incr", 0.75), "chin-prominent-incr": 0.35,
                                      "nose-hump-incr": 0.4, "neck-scale-vert-incr": 0.6, "head-oval": 0.4, "eyebrows-angle-down": 0.6,
                                      "chin-bones-incr": 0.3, "mouth-angles-down": 0.4},
                       texture=2048, subdivide=True,
                       paint={"tone": (0.74, 0.69, 0.71), "age": 0.9, "weathered": 0.2, "lips": (0.56, 0.4, 0.5), "hair_colour": (0.1, 0.08, 0.09),
                              "stain": ((0.36, 0.14, 0.42), 0.5), "hollow": 0.75},
                       hair_colour="#1c1619",
                       hair=[("swept_back", {"count": 720, "volume": 0.034, "tail": False, "wave": 0.009, "width": 0.0105}),
                             ("swept_back", {"count": 150, "volume": 0.037, "tail": False, "wave": 0.011, "width": 0.0105, "colour": "#b9b3b6"}),
                             ("bun", {"radius": 0.052, "height": 0.055}), ("bun", {"radius": 0.05, "height": 0.058, "colour": "#8f898d"}),
                             ("pins", {"height": 0.055, "colour": "#b58cff"})]),
})


def resolve(spec, assets):
    def fill(v):
        return v.replace(A, assets) if isinstance(v, str) else v
    return {k: fill(v) for k, v in spec.items()}

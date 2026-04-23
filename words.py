"""English word lists used by recording mode and as a reference for UPR predictions."""

LIST_A = [
    "foot", "ocean", "morning", "rocket", "oven", "sock", "hexagon", "boot",
    "nose", "musician", "holiday", "candy", "reflection", "elephant", "shower",
    "avalanche", "monument", "thermometer", "cathedral", "moon", "street",
    "mosquito", "alligator", "ring", "sheep", "stocking", "circus", "clarinet",
    "shirt", "vegetable", "limousine", "tornado", "lunch",
]

LIST_B = [
    "bag", "coach", "officer", "snake", "moccasin", "minister", "carrot",
    "propeller", "rope", "corner", "mechanic", "volcano", "animal",
    "certificate", "carriage", "balloon", "ornament", "river", "microscope",
    "hurricane", "package", "secretary", "rectangle", "lamp", "teacher",
    "furniture", "bat", "saxophone", "cherry", "caterpillar", "corn", "wood",
    "medicine",
]

LIST_C = [
    "key", "carnation", "library", "movie", "shovel", "daffodil", "telescope",
    "president", "icicle", "magician", "galaxy", "ghost", "beach", "acrobat",
    "cloud", "garden", "bench", "magazine", "gorilla", "pine", "lemonade",
    "pyramid", "bubble", "cinnamon", "music", "bird", "coffee", "jacket",
    "cucumber", "mansion", "glacier", "orchestra", "asparagus",
]

LISTS = {"A": LIST_A, "B": LIST_B, "C": LIST_C}
LIST_ORDER = ["A", "B", "C"]
ALL_WORDS = sorted({w for lst in LISTS.values() for w in lst})

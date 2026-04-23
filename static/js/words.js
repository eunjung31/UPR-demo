/**
 * words.js — English word lists for the UPR-demo recording mode.
 * Three lists (A, B, C), 33 words each, recorded in order per speaker.
 */

const WORD_LISTS = {
  A: [
    "foot","ocean","morning","rocket","oven","sock","hexagon","boot",
    "nose","musician","holiday","candy","reflection","elephant","shower",
    "avalanche","monument","thermometer","cathedral","moon","street",
    "mosquito","alligator","ring","sheep","stocking","circus","clarinet",
    "shirt","vegetable","limousine","tornado","lunch",
  ],
  B: [
    "bag","coach","officer","snake","moccasin","minister","carrot",
    "propeller","rope","corner","mechanic","volcano","animal",
    "certificate","carriage","balloon","ornament","river","microscope",
    "hurricane","package","secretary","rectangle","lamp","teacher",
    "furniture","bat","saxophone","cherry","caterpillar","corn","wood",
    "medicine",
  ],
  C: [
    "key","carnation","library","movie","shovel","daffodil","telescope",
    "president","icicle","magician","galaxy","ghost","beach","acrobat",
    "cloud","garden","bench","magazine","gorilla","pine","lemonade",
    "pyramid","bubble","cinnamon","music","bird","coffee","jacket",
    "cucumber","mansion","glacier","orchestra","asparagus",
  ],
};

const LIST_ORDER = ["A", "B", "C"];

function shuffled(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

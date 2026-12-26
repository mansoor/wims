/** Everyday ways of asking, and the things they usually mean. Works offline and without AI. */ // FND-8
const GROUPS: [ask: string, means: string][] = [
  ['hang picture frame wall art', 'hammer nail hook drill level screw'],
  ['cut paper cloth', 'scissors knife cutter blade'],
  ['cut wood', 'saw jigsaw handsaw'],
  ['open bottle wine beer', 'corkscrew opener'],
  ['open can tin', 'opener'],
  ['open parcel box package', 'knife cutter scissors'],
  ['see dark light power outage blackout', 'flashlight torch headlamp lantern candle'],
  ['clean floor carpet rug', 'vacuum mop broom hoover cleaner'],
  ['clean window glass', 'squeegee spray cloth'],
  ['charge phone laptop battery', 'charger cable adapter usb power'],
  ['plug abroad travel foreign socket', 'adapter converter'],
  ['tighten loosen screw', 'screwdriver drill allen hex'],
  ['tighten loosen bolt nut', 'wrench spanner socket pliers'],
  ['stick glue join repair broken', 'glue tape epoxy adhesive'],
  ['leak pipe water plumbing', 'wrench tape sealant bucket plunger'],
  ['blocked sink toilet drain', 'plunger snake cleaner'],
  ['fever ill sick pain headache', 'thermometer medicine paracetamol ibuprofen tablet'],
  ['cut hurt wound bleeding', 'bandage plaster first aid antiseptic'],
  ['rain wet weather', 'umbrella raincoat jacket boot'],
  ['snow ice winter', 'shovel salt scraper glove scarf sled'],
  ['fly abroad passport trip flight', 'passport suitcase luggage visa'],
  ['sleep outside camp', 'tent sleeping bag mattress lantern'],
  ['cook outside barbecue', 'grill charcoal stove tongs'],
  ['measure length size', 'tape ruler level'],
  ['weigh', 'scale'],
  ['paint wall room', 'paint roller brush tray tape'],
  ['reach high ceiling bulb', 'ladder step stool'],
  ['sew button hem', 'needle thread sewing kit'],
  ['wrap present gift', 'wrapping paper ribbon tape bow'],
  ['christmas holiday tree', 'ornament light tinsel wreath garland decoration'],
  ['birthday party', 'candle balloon banner plate'],
  ['swim beach pool', 'towel goggles swimsuit float sunscreen umbrella'],
  ['tv television screen connect', 'hdmi cable remote'],
  ['internet wifi network', 'router modem ethernet cable'],
  ['pump tire ball bike', 'pump inflator'],
  ['tow start car battery', 'jumper cable tow rope'],
  ['garden plant dig', 'shovel spade trowel rake hose'],
  ['water plant lawn', 'hose sprinkler can'],
  ['cut grass lawn hedge', 'mower trimmer shears'],
  ['iron crease shirt', 'iron board steamer'],
  ['seat guest sit extra', 'chair stool bench'],
  ['write sign draw', 'pen pencil marker'],
  ['print document copy', 'printer ink paper toner'],
  ['proof identity id official', 'passport licence license certificate birth'],
  ['mouse bug insect pest', 'trap spray repellent'],
  ['smoke fire safety', 'extinguisher alarm detector blanket'],
  ['bake cake', 'tin pan mixer whisk tray'],
  ['baby infant', 'stroller crib bottle monitor diaper'],
];
const SAME: string[][] = [
  ['flashlight', 'torch'],
  ['couch', 'sofa'],
  ['vacuum', 'hoover'],
  ['wrench', 'spanner'],
  ['trash', 'garbage', 'rubbish'],
  ['bin', 'tub', 'tote', 'crate'],
  ['closet', 'wardrobe', 'cupboard'],
  ['cable', 'cord', 'lead', 'wire'],
  ['tv', 'television'],
  ['fridge', 'refrigerator'],
  ['sneaker', 'trainer', 'shoe'],
  ['bandaid', 'plaster', 'bandage'],
  ['duvet', 'comforter', 'quilt'],
  ['cooler', 'icebox'],
  ['stove', 'cooker'],
  ['diaper', 'nappy'],
  ['laptop', 'notebook', 'computer'],
  ['earphone', 'headphone', 'earbud'],
  ['suitcase', 'luggage'],
  ['pants', 'trouser'],
  ['sweater', 'jumper', 'pullover'],
  ['tape', 'sellotape'],
  ['photo', 'picture'],
];
const list = (s: string) => s.split(' ');

/** Other words worth trying for this search. */
export function relatedWords(words: string[]): string[] {
  const out = new Set<string>();
  for (const w of words) for (const same of SAME) if (same.includes(w)) same.forEach((x) => out.add(x));
  for (const [ask, means] of GROUPS) {
    const asked = list(ask);
    const hits = words.filter((w) => asked.includes(w)).length;
    if (hits >= Math.min(2, words.length)) list(means).forEach((x) => out.add(x));
  }
  words.forEach((w) => out.delete(w));
  return [...out];
}

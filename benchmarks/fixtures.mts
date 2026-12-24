/** Serializes itself, so the JSON serializer streams it instead of writing it in one step. */
class Money {
  #cents: number;
  constructor(cents: number) {
    this.#cents = cents;
  }
  toJSON(): string {
    return (this.#cents / 100).toFixed(2);
  }
}

const words = "amber basin cedar delta ember fjord grove haven inlet jetty".split(" ");
const pick = (seed: number) => words[(seed * 7919) % words.length];

function createRow(id: number) {
  return {
    id: `0193${((id + 1) * 2_654_435_761).toString(16).padStart(12, "0")}`,
    title: `${pick(id)} ${pick(id + 3)} ${pick(id * 5 + 1)}`,
    author: { id: (id * 7919) % 1009, name: `${pick(id + 2)}-${id}`, verified: id % 3 === 0 },
    tags: [pick(id + 4), pick(id + 6)],
    score: ((id * 104_729) % 10_007) / 100,
    createdAt: new Date(1_750_000_000_000 + id * 86_413_000),
    archivedAt: null,
  };
}

/** A list page of resolved, plain rows. */
export const plainRows = Array.from({ length: 50 }, (_, id) => createRow(id));

/** The same page with one self-serializing value per row, so it is written in many chunks. */
export const streamedRows = plainRows.map((row, id) => ({ ...row, price: new Money(id * 1999) }));

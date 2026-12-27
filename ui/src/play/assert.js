// The simulator only uses strict equality for its numeric/boolean invariants.
export default {
  equal(actual, expected, label) {
    if (!Object.is(actual, expected)) throw new Error(`${label}: ${actual} !== ${expected}`);
  },
};

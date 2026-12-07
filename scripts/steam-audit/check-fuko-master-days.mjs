import assert from 'node:assert/strict'

// These lists contain the regular pranks whose skill can increase in each
// event. Attempts that retry or give a special prank without a skill increase
// do not add a regular advancement.
const days = [
  [21, ['nose']],
  [22, ['nose', 'place']],
  [23, ['nose', 'place', 'person']],
  [24, ['nose', 'place', 'person', 'carving']],
  [25, ['nose', 'place', 'person', 'carving']],
  [26, ['nose', 'place']],
  [28, ['nose', 'carving']],
  [29, ['nose', 'place', 'carving']],
]

function paths(available) {
  let routes = [{ ranks: { nose: 0, place: 0, person: 0, carving: 0 }, choices: [] }]
  for (const [day, actions] of available) {
    routes = routes.flatMap((route) => [
      route,
      ...actions.filter((kind) => route.ranks[kind] < 2).map((kind) => ({
        ranks: { ...route.ranks, [kind]: route.ranks[kind] + 1 },
        choices: [...route.choices, [day, kind]],
      })),
    ])
  }
  return routes.filter(({ ranks }) => Object.values(ranks).every((rank) => rank === 2))
}

const eligible = paths(days)
assert.ok(eligible.length > 0)
assert.equal(paths(days.filter(([day]) => day !== 25)).length, 0)
console.log('PASS: all four skills need eight advancements; seven remaining days cannot suffice')
console.log(JSON.stringify(eligible.find(({ choices }) => choices[1][1] === 'nose').choices))

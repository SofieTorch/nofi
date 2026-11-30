#metadata((
  title: "Shade and heat in the street",
  chapter: 2,
  status: "draft",
  due: datetime(year: 2026, month: 12, day: 18),
)) <properties>


= Shade and heat in the street

// Ask Lin whether the 2023 sensors were recalibrated before the summer.
Trees cool a street in two ways: their crowns *shade* the ground and the walls, and their leaves give off water that takes heat with it as it evaporates @ortega2024. Yet most planting plans still start from maps of canopy alone @kowalski2023, which say little about the air people actually walk through.#footnote[Satellites measure how hot roofs and roads are. At midday that can differ from the air by more than ten degrees.]

== How much cooler?

Ortega and colleagues model a street's afternoon temperature as

$ T = alpha + beta C + gamma C^2 + delta S $

where $C$ is the share of canopy within 100 m and $S$ the share of sealed surfaces. Because $gamma < 0$, #highlight[each added point of canopy cools a little less than the one before], so the first trees in a bare street give the largest gains (see #link("Papers/Canopy cooling notes.typ")[my notes on the paper]).

#table(
  columns: (1fr, 1fr, 1fr),
  stroke: (x: none, y: 0.5pt + luma(180)),
  fill: (x, y) => if calc.odd(y) { luma(245) },
  [*Canopy*], [*Afternoon °C*], [*Hottest days °C*],
  [Under 10%], [31.8], [36.4],
  [10–30%], [30.9], [35.0],
  [Over 30%], [30.3], [34.1],
)

At night the pattern turns around: dense crowns trap the heat released by the ground, and leafy streets cool more slowly after sunset @lindqvist2021.

== Who gets the shade?

Shade is not shared evenly. In most of the cities studied, lower-income neighbourhoods have markedly less canopy than wealthier ones @adeyemi2020. A programme that plants where trees are fewest would therefore cool the hottest streets _and_ the people with the fewest other ways to escape the heat.

#columns(2)[
#lorem(50)
#colbreak()
#lorem(50)
]

#bibliography("/references.bib")

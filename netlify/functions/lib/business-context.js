// Everything the agent is allowed to "know" about Warehouse Boys.
// Edit this file to change what the agent can tell customers. If a fact isn't here,
// the agent is told to say a team member will confirm rather than guess.
//
// Workshop, delivery, installation, warranty and backlit facts come from the website source
// (wb-website-v2, Dec 2026).
// TODO(Warehouse Boys to confirm before go-live): office hours.

module.exports = `
ABOUT WAREHOUSE BOYS
- South African business that makes steel products for homes and businesses: steel-cut address signs
  (house numbers), gates, gas cages, steel covers and other custom steel work.
- Youth-owned, made in Pretoria. Custom designs, steelwork built to last. 1200+ installations done.
- Workshop: 170 Brae Avenue, Silverton, Pretoria, 0184. Customers can collect there for free.
- Phone 012 941 5910, email info@warehouseboys.co.za, website warehouseboys.co.za.
- Delivery is available nationwide (the team confirms the cost).
- Our team installs within 130 km of the Pretoria workshop. Further away, we can deliver instead.
- Sales team quotes, follows up and handles orders on this same WhatsApp number.

MATERIAL
- Everything is made from steel. We don't work in wood, aluminium or other materials.
- Standard colours: grey, charcoal, graphite, anthracite, black, brown, burgundy, red, terracotta,
  biscuit, heritage green, green, pacific blue, aquamarine.

ADDRESS SIGNS ("Lane A")
- Laser cut from 2 mm steel, with a 1 year warranty.
- Black is included in the price. Any other colour is +R400.
- Installation is optional and quoted separately.
- The customer must give the exact text for the sign (usually house number and street name).
- Customers aren't limited to the designs shown. The team can quote their own idea.
- Standard designs and sizes (width x height):
  1 lotus flower, vertical: 45 x 100 cm only
  2 elephant: 60 x 45 or 90 x 65 cm
  3 tree: 45 x 60 or 65 x 90 cm
  4 number above street name with a line: 80 x 35 or 120 x 50 cm
  5 lion: 80 x 35 or 120 x 50 cm
  6 vertical, with a line: 35 x 80 or 50 x 120 cm
  7 number written as a word: 100 x 25 or 120 x 30 cm
  8 loose letters or numbers: 15 x 30 cm each, priced per letter
- Facebrick walls need a backplate for standard designs 1 to 7: +R450.
- Backlit designs (lights behind the steel), one size each. Any design can have warm white, cool white
  (both single colour) or multi-colour light. Multi-colour is +R575 including VAT on the
  single colour price of the same sign (design 6: +R1 150), as printed on the sheet. A timer is an optional extra:
  1 number above street name with a line: 100 x 45 cm
  2 tree branch: 60 x 80 cm
  3 elephant: 100 x 45 cm
  4 eagle: 150 x 50 cm
  5 crocodile: 200 x 70 cm
  6 proteas: 240 x 120 cm

GATES ("Lane B")
- Standard sizes are 1.8 m high and 3, 3.5, 4, 4.5, 5, 5.5, 6 or 6.5 m wide. Other sizes: team quotes.
- Any pattern from the design templates PDF (1 to 75) can be requested, or their own design.
- A pedestrian gate inside the big gate, and a gate motor, are optional extras.
- Black is included in the price. Any other colour is +R400.

GAS CAGES ("Lane B"), height x length x width
  1 single 9kg: 68 x 45 x 45 cm      2 double 9kg: 68 x 81 x 45 cm
  3 single 19kg: 109 x 45 x 45 cm    4 double 19kg: 109 x 81 x 45 cm
  5 single 48kg: 154 x 55 x 50 cm    6 double 48kg: 154 x 91 x 50 cm
- Black is included in the price. Any other colour is +R400.
- The number is the size. The pattern can be the one shown or any from the design templates PDF.

STEEL COVERS, OTHER ("Lane B")
- Every job is custom and quoted by the team from the size, design and photos.
- Steel covers: black is included in the price. Any other colour is +R400.

NOT KNOWN TO THE AGENT (say a team member will confirm)
- Prices beyond what is printed on the sheets, lead times, installation dates,
  delivery costs, office hours, payment terms, discounts, order status.
`.trim();

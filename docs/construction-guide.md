# Construction and coordinates

[Back to the user guide](../README.md#physical-construction)

Maze Studio produces a physical plan, not a building permit, engineering
drawing, safety inspection or game-world simulation. Verify materials, local
rules, installation tolerances, accessibility and site conditions yourself.
The app's checks concern its modeled geometry and configured constraints.

## Set up the physical design

1. Measure the available width and depth and enter them in a convenient
   display unit. Internal geometry uses meters; changing units converts inputs.
2. Enter actual wall thickness and the minimum clear passage needed by the
   intended users. Clearance is between wall surfaces, not centerlines or a
   nominal grid pitch. Allow real-world construction tolerances separately.
3. If all ordinary corridors must have a particular clear width, enable
   uniform width and enter a value at least as large as the minimum. Otherwise
   the generator may use different widths by direction. Read the resulting
   minimum–maximum width range rather than assuming it equals the minimum.
4. If building with fixed modules, enable the construction increment and
   enter the physical module size. Applicable placements and dimensions must
   fit it. Exact chamber areas, wall thickness and openings must also fit
   together; the tool reports failure rather than shrinking requirements.
5. Add up to three chambers and enter their exact usable interior areas.
   Chambers are independent of objective roles; entrances and exits connect
   to ordinary corridors, not chamber interiors.
6. Generate, then inspect the **actual generated dimensions**, width range,
   topology count and verification status. Requested bounds are not
   necessarily the occupied dimensions. Enable Dimensions and Grid for a
   transfer reference.

Thicker walls, wider passages, larger chambers and more nodes compete for
space. Infeasibility and bounded search exhaustion are different; changing
dimensions or constraints may permit a result but does not demonstrate that
the original design was mathematically impossible.

## Reading the grid

With **Grid** on, the exterior coordinate labels use actual rendered bounds
and rendered display units. The origin is **bottom-left (0, 0)**; X increases
to the right, Y increases upward. For example, on a 40 m × 30 m rendered
design, the upper-right bound is (40 m, 30 m). Coordinate labels are physical
positions, not wall-centerline dimensions or passage-clearance measurements.
SVG's internal drawing coordinate convention may differ; use the displayed
physical annotations rather than interpreting raw SVG coordinates as this
bottom-left system.

Minor grid intervals follow the rendered construction increment when enabled,
otherwise one rendered display unit. Major lines occur every five intervals.
The viewport uses a fixed 800-pixel-wide density estimate to calculate label
intervals; this is not measured responsive viewport width. It suppresses dense
grid lines as zoom changes without moving their physical alignment, and label
density is thinned for readability. Grid lines can
continue over chamber fill. A pending units or increment edit does not alter
the existing design's grid.

Walls are shown with thickness and square ends; solid gray regions are
non-traversable material. Chamber fill and semantic markers are visual aids.
Portal marker shapes indicate type and orientation, not a construction
instruction to leave every marked portal open. The designated wall overlay
identifies the specific wall in a verified pair; the displayed state differs
between addition and removal modes.

## Export and transfer

Enable the overlays you need before export. SVG and PNG are assembled from the
whole rendered geometry with exterior padding, regardless of viewport
pan/zoom; they are not screenshots. SVG is vector artwork. PNG offers
25/50/100 pixels per physical meter, default 50; padding increases the overall
pixel dimensions. A 40 m-wide geometry occupies approximately 2,000 pixels at
50 px/m before padding, not the entire exported image width. Edge and total
canvas limits can require a lower setting. SVG avoids the raster canvas limit
but a very fine exported grid can still be large.

Use the annotated actual dimensions and physical coordinates to scale any
print or drawing. A printer, image viewer or game editor may rescale an image;
pixel dimensions alone do not ensure a 1:1 print. Verify a known dimension
after transfer and measure actual wall surfaces and corridor clearance before
construction.

Save a project JSON for the complete rendered geometry and configuration; a
share link instead reconstructs the selected candidate using compatible
algorithms. Both may be rejected for incompatible versions. Retain the export and
record the rendered seed and version, but do not assume seed alone reproduces
the design across versions.

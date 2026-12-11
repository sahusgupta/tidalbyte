# Flüd landing

The first screen pairs a local USDA / USGS aerial of central Houston with the bounding boxes of the Downtown and Medical Center study areas. The map reuses the same georeferenced image as the five-area chooser. Labels and the scale bar describe geography. They do not represent a storm simulation.

- **Open simulator** opens the five-area chooser at `#/simulate`. Each area has a direct `#/zone/<id>` link. Legacy atlas links continue to resolve to the chooser.
- **Try the 3D demo** opens the standalone portfolio player at `/demo/index.html`.
- **Explore the globe** starts the optional scroll from Earth to the Houston aerial. Reduced motion disables camera interpolation. If WebGL fails, the local Houston image and area navigation remain available.

The initial screen uses the existing Source Sans 3 and Baskervville typefaces. Cesium loads on the first scroll into the globe journey. Provider credits stay visible on imagery, and the keyboard skip link opens the area chooser.

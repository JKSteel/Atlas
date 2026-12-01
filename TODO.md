# To do

## Open

Nothing open. Add new items here.

## Done

1. Resizing the application keeps the globe centred.
2. Text at the top says when high-res textures are loading.
3. Video mute control uses icons and the correct state.
4. Subtle video progress bar at the bottom of videos.
5. Nearest place name and date in the media panel footer, e.g. "Name x, Name y — 19th Jan 2026".
6. Media animates out when closed, matching how it animates in.
7. Cycle to previous/next media within the category, rotating the globe to centre on each without changing zoom.
8. Pins appearing in the wrong locations and changing as you zoom or rotate. Three causes fixed (Dec 2026):
   - split-pin offsets were computed for one camera view and went wrong after rotating;
   - far-side pins could be merged with front-side ones;
   - at startup, globe.gl's intro spin left some far-side pins showing and some front-side ones hidden until the first camera move.

   Pins were also drawn centred on their location rather than anchored at the tip.
9. Position counter in the media panel (e.g. "12 / 33"), counting whatever the cycle setting covers: the category, all active layers, or an opened cluster.

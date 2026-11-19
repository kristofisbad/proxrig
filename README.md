# ProxRig

Makes layers react to nearby drivers with Move, Scale, Rotate, Opacity, or a
**Pose** you animate yourself. Scale is enabled by default, and the reaction
uses a fixed ease-out falloff.

## Quick start

1. Select one or more driver layers and click **Set drivers**.
2. Select the target layers.
3. Choose the reactions and click **Create**.
4. Adjust the controls on the generated **ProxRig** guide layer.

The drivers stay set until you click **Set drivers** again, so you can create
more reactions with the same drivers.

## Pose

Pose reacts with any property you can keyframe: a shape's Roundness, a Tint
amount, a color, a precomp's Time Remap, and so on.

1. On one layer, the pose layer, key the properties from rest (first key) to
   full reaction (last key). You can hide that layer; ProxRig never changes it.
2. Select it and click **Set pose**, which also checks **Pose**.
3. Set drivers, select the targets, and click **Create**.

Each target moves from its own value toward the pose as a driver comes close.
Sizes and opacities scale with the pose, other numbers and positions shift by
the pose's change, colors blend, and dropdowns and checkboxes switch halfway.
Key Time Remap on a precomp pose layer to make each target precomp play its
animation as the driver passes (enable Time Remap on the targets too). A
property a target doesn't have, or one that already has an expression, is
skipped and listed in the status tooltip. Edit the pose keys any time; point
the guide's **Pose** control at another layer to swap poses live, and click
Update after keying a new property. Pose can't change a property that a
checked Move, Scale, Rotate, or Opacity already changes.

## Guide controls

- **Range**: how far (in composition pixels) a driver reaches.
- **Inner Range**: layers closer than this react at full strength; the
  reaction fades out between Inner Range and Range. 0 fades from the start.
- **Delay**: seconds of lag for layers at the edge of Range, so farther layers
  react later and the reaction ripples outward. 0 is off.
- **Variation**: percent of random difference between layers, so they don't
  all react the same. 0 is off.
- **Combine**: when on, all drivers add together; when off, only the nearest
  driver counts.
- **Move**, **Scale**, **Rotate**, **Opacity**: how strongly each checked
  reaction responds. Negative amounts push away (Move) or fade out (Opacity).
- **Pose**: the pose layer (only with Pose).
- **Driver 1**, **Driver 2**, …: the drivers. You can point one at a different
  layer directly.

All reactions share the same strength, so changing Move does not weaken or
amplify Scale, Rotate, or Opacity. Delay measures each layer's distance when
you click Create or Update; click Update after rearranging layers.

## Changing a reaction

Select any layer of a reaction (a target or its guide):

- **Update** applies the checked reactions. To add layers, select them
  together with the reaction and click Update. If you set new drivers first,
  Update uses them. The status line says what Update will do.
- **Bake** replaces the whole reaction with ordinary keyframes over the work
  area.
- **Remove** restores the original values right away. With only some targets
  selected it removes just those; with the guide selected it removes the whole
  reaction. It also cleans up a damaged reaction, such as one whose guide was
  deleted. Anything you added to the guide is kept.

If you delete the guide, a driver, **Range**, or an amount control, the
reaction switches off and the layer shows its own values.

Problems appear in the status line at the bottom of the panel. Hover it for
details.

## Limits

Large reactions (hundreds of targets) preview slowly, especially with Move
on. Bake them before final renders. Cameras and lights can't be drivers or
targets. Visible 2D centers ignore Glow, Blur, and other effect halos.
Reactions made by older ProxRig versions show **Old reaction found.** and are
left untouched. ProxRig reactions and AutoCarousel 11 carousels can drive the same card
properties: the carousel lays the cards out and the reaction acts on top.
Bake the carousel before baking a reaction on its cards.

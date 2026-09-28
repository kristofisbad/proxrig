# ProxRig

Makes layers react to the nearest driver with Move, Scale, Rotate, or Opacity.
Scale is enabled by default, and the reaction uses a fixed ease-out falloff.

## Quick start

1. Select one or more driver layers and click **Set drivers**.
2. Select the target layers.
3. Choose the reactions and click **Create**.
4. Adjust **Range** and the enabled reaction amounts on the generated
   **ProxRig** guide layer.

Range is measured in composition pixels. All enabled reactions share the same
proximity strength, so changing Move does not weaken or amplify Scale, Rotate,
or Opacity. Negative amounts push away (Move) or fade out (Opacity).

The drivers stay set until you click **Set drivers** again, so you can create
more reactions with the same drivers.

## Changing a reaction

Select any layer of a reaction (a target or its guide):

- **Update** applies the checked reactions. If you set new drivers first, the
  status line says so and Update uses them.
- You can also re-point a guide's **Driver** Layer Control directly.
- **Bake** replaces the reaction with ordinary keyframes over the work area.
- **Remove** restores the original values right away. It also cleans up a
  damaged reaction, such as one whose guide was deleted. Anything you added
  to the guide is kept.

If you delete the guide, a driver, **Range**, or an amount control, the
reaction switches off and the layer shows its own values.

Problems appear in the status line at the bottom of the panel. Hover it for
details.

## Limits

Cameras and lights can't be drivers or targets. Visible 2D centers ignore
Glow, Blur, and other effect halos. Reactions made by older ProxRig versions
show **Old reaction found.** and are left untouched.

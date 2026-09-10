# ProxRig.jsx (v9)

Makes layers react to the nearest driver with Move, Scale, Rotate, or Opacity.
Scale is enabled by default, and the reaction uses a responsive fixed falloff.

## Quick start

1. Select one or more driver layers and click **Set drivers**.
2. Select the target layers.
3. Choose the reactions and click **Create**.
4. Adjust **Range** and the enabled reaction amounts on the generated
   **ProxRig** guide.

Range is measured in composition pixels. All enabled reactions share the same
proximity strength, so changing Move does not weaken or amplify Scale, Rotate,
or Opacity.

To change drivers, select the new drivers, click **Set drivers**, then select any
member of the reaction and click **Update**. You can also replace a guide's
**Driver** Layer Control directly. Use **Bake** to create ordinary keyframes or
**Remove** to reveal the original values immediately.

## Limits

Cameras and lights cannot be drivers. Visible 2D centers ignore Glow, Blur, and
other effect halos. ProxRig v9 leaves reactions created by older versions
untouched.

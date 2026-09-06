# ProxRig.jsx (v8)

Makes layers react to the nearest driver with Position, Scale, Rotation, or
Opacity. Scale is enabled by default.

## Quick start

1. Select one or more driver layers and click **Set drivers**.
2. Select the target layers.
3. Choose the reactions and click **Create reaction**.
4. Adjust **Range**, the reaction amounts, and the **Response** curve on the
   generated guide.

To change drivers, select the new drivers, click **Set drivers**, then select any
member of the reaction and click **Update reaction**. Use **Keep result** to
create ordinary keyframes or **Remove reaction** to restore the original values.

## Limits

Cameras and lights cannot be drivers. Visible 2D centers ignore Glow, Blur, and
other effect halos.

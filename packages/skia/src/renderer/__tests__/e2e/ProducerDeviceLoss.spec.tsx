import { itRunsE2eOnly } from "../../../__tests__/setup";
import { AlphaType, ColorType } from "../../../skia/types";
import type { SkImage } from "../../../skia/types";
import { surface, wait } from "../setup";

// Whether two recordings are in flight when the device goes is a matter of
// timing, so the device is lost several times while the canvas animates.
const LOSSES = 10;
// A device lost within five seconds of its creation counts as a replacement
// that did not take, and the next replacement waits longer (DawnContext's
// kShortLived), so each loss comes after that.
const SETTLE_MS = 5500;

const readAllPixels = async (image: SkImage) => {
  const pixels = await image.readPixels(0, 0, {
    width: image.width(),
    height: image.height(),
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  if (pixels === null) {
    throw new Error("The snapshot has no readable pixels");
  }
  return pixels;
};

const differ = async (a: SkImage, b: SkImage) => {
  const first = await readAllPixels(a);
  const second = await readAllPixels(b);
  return (
    first.length !== second.length ||
    first.some((channel, index) => channel !== second[index])
  );
};

describe("A canvas animating through GPU device losses", () => {
  itRunsE2eOnly(
    "keeps drawing on each device that replaced a lost one",
    async () => {
      await surface.screen("AnimatedCanvas");
      // The device made at launch counts as short-lived too.
      await wait(SETTLE_MS);
      for (let loss = 1; loss <= LOSSES; loss++) {
        const replaced = await surface.eval((Skia, ctx) => {
          const { lost } = Skia.gpu;
          ctx.forceGpuDeviceLoss();
          return lost.then(() => Skia.gpu.isAvailable);
        }, {} as { forceGpuDeviceLoss: () => void });
        expect(replaced).toBe(true);
        const replacedAt = Date.now();
        // The screen is requested again without being mounted again.
        const before = await surface.screen("AnimatedCanvas");
        await wait(300);
        const after = await surface.screen("AnimatedCanvas");
        const moved = await differ(before, after);
        // A canvas that did not move is looked at again 3 s later.
        let movedLater: boolean | undefined;
        if (!moved) {
          await wait(3000);
          const later = await surface.screen("AnimatedCanvas");
          await wait(300);
          movedLater = await differ(
            later,
            await surface.screen("AnimatedCanvas")
          );
        }
        expect({ loss, moved, movedLater }).toEqual({ loss, moved: true });
        await wait(Math.max(0, replacedAt + SETTLE_MS - Date.now()));
      }
    }
  );
});

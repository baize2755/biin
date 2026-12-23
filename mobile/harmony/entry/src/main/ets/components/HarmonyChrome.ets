import { LengthMetrics, uiMaterial } from '@kit.ArkUI';
import { HdsNavigationTitleBarOptions, ScrollEffectType as HdsScrollEffectType, hdsMaterial } from '@kit.UIDesignKit';

// The system insets are applied once by the page. Only the MINI title occupies
// these 56 vp. For a scrolling screen the space belongs INSIDE the scroll content.
export const TITLE_BAR_HEIGHT: number = 56;

export function harmonyTitleBar(header: CustomBuilder, reserveTitle: boolean = false): HdsNavigationTitleBarOptions {
  const options: HdsNavigationTitleBarOptions = {
    content: { stackBuilder: header },
    style: {
      scrollEffectOpts: {
        enableScrollEffect: true,
        scrollEffectType: HdsScrollEffectType.GRADIENT_BLUR,
        blurEffectiveStartOffset: LengthMetrics.vp(0),
        blurEffectiveEndOffset: LengthMetrics.vp(32)
      },
      systemMaterialEffect: {
        materialType: hdsMaterial.MaterialType.ADAPTIVE,
        materialLevel: hdsMaterial.MaterialLevel.ADAPTIVE
      }
    },
    avoidLayoutSafeArea: false,
    enableComponentSafeArea: reserveTitle
  };
  return options;
}

// Native material is limited to the control. No duplicate translucent bitmap,
// page-wide filter, or simulated glass painted over the text.
export function glassButtonMaterial(): uiMaterial.ImmersiveMaterial {
  const reduced: boolean = AppStorage.get<boolean>('reducedMotion') === true;
  const glow: uiMaterial.LightEffectOptions = {};
  const options: uiMaterial.ImmersiveOptions = {
    style: uiMaterial.ImmersiveStyle.ULTRA_THIN,
    colorInvert: true,
    interactive: !reduced,
    lightEffect: reduced ? null : glow,
    applyShadow: false
  };
  return new uiMaterial.ImmersiveMaterial(options);
}

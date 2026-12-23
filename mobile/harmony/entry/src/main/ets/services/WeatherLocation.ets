import { abilityAccessCtrl, common, Permissions } from '@kit.AbilityKit';
import { geoLocationManager } from '@kit.LocationKit';
import { nearestWeatherCity, WeatherPlace } from '../core/Today';

const APPROXIMATE: Permissions = 'ohos.permission.APPROXIMATELY_LOCATION';

// A single foreground sample, scoped to the current action. Neither the location
// object nor its coordinates can escape this function, even on an error.
export async function nearbyCity(context: common.UIAbilityContext, places: WeatherPlace[], allowPrompt: boolean,
  active: () => boolean): Promise<string> {
  if (!active() || !places.length) {
    return '';
  }
  try {
    const authority = abilityAccessCtrl.createAtManager();
    const granted = abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED;
    if (authority.checkAccessTokenSync(context.applicationInfo.accessTokenId, APPROXIMATE) !== granted) {
      if (!allowPrompt) {
        return '';
      }
      const response = await authority.requestPermissionsFromUser(context, [APPROXIMATE]);
      if (response.authResults[0] !== granted) {
        return '';
      }
    }
    if (!active() || !geoLocationManager.isLocationEnabled()) {
      return '';
    }
    const request: geoLocationManager.SingleLocationRequest = {
      locatingTimeoutMs: 9500,
      locatingPriority: geoLocationManager.LocatingPriority.PRIORITY_LOCATING_SPEED
    };
    const fix = await geoLocationManager.getCurrentLocation(request);
    return active() ? nearestWeatherCity(fix.latitude, fix.longitude, places) : '';
  } catch (_) {
    return '';
  }
}

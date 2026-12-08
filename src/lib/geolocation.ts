import type { LatLng } from "./draft";

function geolocationError(error: GeolocationPositionError): string {
  switch (error.code) {
    case error.PERMISSION_DENIED:
      return "Permite el acceso a tu ubicación en el navegador (configuración del sitio) y vuelve a intentar.";
    case error.POSITION_UNAVAILABLE:
      return "No se pudo obtener la ubicación. Revisa que el GPS esté encendido.";
    default:
      return "Tardó demasiado en obtener la ubicación. Inténtalo de nuevo.";
  }
}

/**
 * Where the phone is, accepting a fix up to `maximumAge` ms old and waiting at
 * most `timeout` ms for it. Rejects with an Error whose message can be shown
 * as is.
 */
export function getPosition(maximumAge: number, timeout = 45_000): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!window.isSecureContext || !("geolocation" in navigator)) {
      reject(new Error("Este navegador no permite obtener la ubicación (se requiere HTTPS)."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        }),
      (err) => reject(new Error(geolocationError(err))),
      // Without mobile data the first GPS fix can take a while.
      { enableHighAccuracy: true, timeout, maximumAge },
    );
  });
}

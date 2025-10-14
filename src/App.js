import React, { useState, useEffect } from "react";
import {
  MapContainer,
  TileLayer,
  Marker,
  Popup,
  Polyline,
  useMapEvents,
} from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CircularProgressbar, buildStyles } from "react-circular-progressbar";
import "react-circular-progressbar/dist/styles.css";
import axios from "axios";
import CONFIG from "./config.example"; 

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl:
    "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
  iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
  shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
});

function LocationMarker({ setCurrentPos }) {
  const [position, setPosition] = useState(null);

  useMapEvents({
    locationfound(e) {
      setPosition(e.latlng);
      setCurrentPos(e.latlng);
    },
  });

  useEffect(() => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const ll = { lat: p.coords.latitude, lng: p.coords.longitude };
          setPosition(ll);
          setCurrentPos(ll);
        },
        () => {
          console.warn("⚠ Location permission denied.");

          setPosition({ lat: 18.5204, lng: 73.8567 });
          setCurrentPos({ lat: 18.5204, lng: 73.8567 });
        }
      );
    }
  }, [setCurrentPos]);

  return position === null ? null : (
    <Marker position={position}>
      <Popup>Your current location</Popup>
    </Marker>
  );
}

function MapClickHandler({ onClick }) {
  useMapEvents({
    click(e) {
      onClick(e);
    },
  });
  return null;
}

export default function App() {
  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState(0);
  const [rpm, setRpm] = useState(0.8); 
  const [alert, setAlert] = useState("");
  const [alertsLog, setAlertsLog] = useState([]);
  const [destAlert, setDestAlert] = useState("");
  const [currentPos, setCurrentPos] = useState({ lat: 18.5204, lng: 73.8567 });
  const [dest, setDest] = useState(null);
  const [traffic, setTraffic] = useState("Unknown");
  const [weather, setWeather] = useState(null);
  const [lastAlertLevel, setLastAlertLevel] = useState(0);
  const [routeCoords, setRouteCoords] = useState([]);
  const [awaitingDestination, setAwaitingDestination] = useState(false);


  const [osrmDistanceKm, setOsrmDistanceKm] = useState(null);
  const [osrmDurationSec, setOsrmDurationSec] = useState(null);

  const [remainingDistance, setRemainingDistance] = useState(null);

  useEffect(() => {
    if (!running) {
      setRpm(0.8); 
      return;
    }

    
    const scaledRpm = +(0.8 + (speed / 220) * (2.0 - 0.8)).toFixed(1);
    setRpm(scaledRpm);

    
    if (speed > 150 && lastAlertLevel < 150) {
      pushAlert("🚨 CRITICAL Overspeed! " + speed + " km/h");
      setLastAlertLevel(150);
    } else if (speed > 120 && lastAlertLevel < 120) {
      pushAlert("🔴 High Speed Danger! " + speed + " km/h");
      setLastAlertLevel(120);
    } else if (speed > 80 && lastAlertLevel < 80) {
      pushAlert("⚠ Overspeed Warning! " + speed + " km/h");
      setLastAlertLevel(80);
    } else if (
      (lastAlertLevel === 150 && speed <= 150) ||
      (lastAlertLevel === 120 && speed <= 120) ||
      (lastAlertLevel === 80 && speed <= 80)
    ) {
      setAlert("");
      setLastAlertLevel(0);
    }
  }, [speed, running]);

  const pushAlert = (msg) => {
    setAlert(msg);
    setAlertsLog((prev) => [
      { msg, time: new Date().toLocaleTimeString() },
      ...prev,
    ]);
  };

  const accelerate = () => {
    if (!running) return;
    setSpeed((s) => Math.min(220, s + 5));
  };

  const brake = () => {
    if (!running) return;
    setSpeed((s) => Math.max(0, s - 10));
  };

  const startSystem = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (p) => {
          const ll = { lat: p.coords.latitude, lng: p.coords.longitude };
          setCurrentPos(ll);
          setAlert("Please select destination on map to start trip");
        },
        () => {
          setAlert("⚠ Unable to fetch live location — using default location.");
        }
      );
    }
    setAwaitingDestination(true);
    setRouteCoords([]);
    setDest(null);
    setOsrmDistanceKm(null);
    setOsrmDurationSec(null);
    setRemainingDistance(null);
  };

  const stopSystem = () => {
    setRunning(false);
    setSpeed(0);
    setRpm(0.8); 
    setAlert("System Stopped");
    setAlertsLog((prev) => [
      { msg: "System Stopped", time: new Date().toLocaleTimeString() },
      ...prev,
    ]);
    setLastAlertLevel(0);
    setRouteCoords([]);
    setDest(null);
    setAwaitingDestination(false);
    setOsrmDistanceKm(null);
    setOsrmDurationSec(null);
    setRemainingDistance(null);
  };

  const onMapClickSetDest = async (e) => {
    if (!awaitingDestination) return;
    const { lat, lng } = e.latlng;
    setDest({ lat, lng });

    const d = distance(currentPos.lat, currentPos.lng, lat, lng);
    setTraffic(d < 5 ? "Low" : d < 20 ? "Moderate" : "Heavy");
    fetchWeather(lat, lng);

    setDestAlert(`📍 Destination set (${Math.round(d)} km)`);
    setTimeout(() => setDestAlert(""), 4000);

    try {
      const res = await fetch(
        `https://router.project-osrm.org/route/v1/driving/${currentPos.lng},${currentPos.lat};${lng},${lat}?overview=full&geometries=geojson`
      );
      const data = await res.json();
      if (data.routes && data.routes.length > 0) {
        const route = data.routes[0];
        const coords = route.geometry.coordinates.map((c) => [c[1], c[0]]);
        setRouteCoords(coords);

        const totalKm = route.distance / 1000;
        setOsrmDistanceKm(Number(totalKm.toFixed(2)));
        setOsrmDurationSec(route.duration);
        setRemainingDistance(Number(totalKm.toFixed(3)));
      }
    } catch (err) {
      console.error("Route fetch error", err);
    }

    setAwaitingDestination(false);
    setRunning(true);
    setAlert("System Started");
    setAlertsLog((prev) => [
      { msg: "System Started", time: new Date().toLocaleTimeString() },
      ...prev,
    ]);
  };

  function distance(lat1, lon1, lat2, lon2) {
    const toRad = (x) => (x * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLon = toRad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(toRad(lat1)) *
        Math.cos(toRad(lat2)) *
        Math.sin(dLon / 2) ** 2;
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  }

  const fetchWeather = async (lat, lon) => {
    if (
      !CONFIG.OPENWEATHER_API_KEY ||
      CONFIG.OPENWEATHER_API_KEY === "YOUR_OPENWEATHER_API_KEY_HERE"
    ) {
      setWeather({ desc: "Simulated Clear", temp: "N/A" });
      return;
    }
    try {
      const res = await axios.get(
        `https://api.openweathermap.org/data/2.5/weather?lat=${lat}&lon=${lon}&appid=${CONFIG.OPENWEATHER_API_KEY}&units=metric`
      );
      setWeather({ desc: res.data.weather[0].main, temp: res.data.main.temp });
    } catch {
      setWeather({ desc: "Weather fetch error", temp: "N/A" });
    }
  };

  useEffect(() => {
    if (!running || routeCoords.length === 0 || remainingDistance === null) return;
    const id = setInterval(() => {
      setRemainingDistance((prev) => {
        if (prev === null) return prev;
        const delta = speed / 3600;
        const next = Math.max(0, +(prev - delta).toFixed(4));
        return next;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [running, speed, routeCoords, remainingDistance]);

  const getTrafficColor = (index, total) => {
    const ratio = index / total;
    if (ratio < 0.33) return "blue";
    if (ratio < 0.66) return "orange";
    return "red";
  };

  const formatDuration = (mins) => {
    if (mins === null || mins === undefined) return "N/A";
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  const getDisplayedEta = () => {
    if (remainingDistance !== null && speed > 1) {
      const hours = remainingDistance / speed;
      const minutes = Math.max(0, Math.round(hours * 60));
      return formatDuration(minutes);
    }
    if (osrmDurationSec) {
      const mins = Math.round(osrmDurationSec / 60);
      return formatDuration(mins);
    }
    return "N/A";
  };

  const displayedDistance =
    remainingDistance !== null
      ? remainingDistance.toFixed(2)
      : osrmDistanceKm !== null
      ? osrmDistanceKm.toFixed(2)
      : null;

  return (
    <div className="h-screen p-2 bg-gradient-to-b from-gray-800 to-black text-white">
      {/* Top alert bar */}
      <div className="w-full mb-2">
        <div className="mx-auto max-w-5xl text-center py-2 rounded-md bg-gray-700">
          <span className="font-bold">
            {destAlert || alert || "All Good - No Alerts"}
          </span>
        </div>
      </div>

      <div className="mx-auto max-w-5xl grid grid-cols-12 gap-4 items-center">
        {/* Left: RPM */}
        <div className="col-span-3 bg-gray-900 rounded p-4 flex flex-col items-center">
          <CircularProgressbar
            value={rpm}
            maxValue={2.0}
            text={`${rpm.toFixed(1)} RPM`}
            styles={buildStyles({
              textColor: "#fff",
              pathColor: rpm > 1.5 ? "red" : rpm > 1.0 ? "orange" : "green",
            })}
          />
        </div>

        {/* Center: Map */}
        <div className="col-span-6 bg-gray-800 rounded p-2" style={{ height: 320 }}>
          <MapContainer
            center={[currentPos.lat, currentPos.lng]}
            zoom={13}
            style={{ height: "100%", width: "100%" }}
          >
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <LocationMarker setCurrentPos={setCurrentPos} />
            <MapClickHandler onClick={onMapClickSetDest} />
            {dest && (
              <Marker position={[dest.lat, dest.lng]}>
                <Popup>Destination</Popup>
              </Marker>
            )}
            {routeCoords.length > 1 &&
              routeCoords.map((coord, i) =>
                i < routeCoords.length - 1 ? (
                  <Polyline
                    key={i}
                    positions={[coord, routeCoords[i + 1]]}
                    color={getTrafficColor(i, routeCoords.length)}
                    weight={5}
                    opacity={0.9}
                  />
                ) : null
              )}
          </MapContainer>

          {/* Distance + ETA */}
          {displayedDistance && (
            <div className="mt-2 text-sm flex justify-between">
              <span>
                📏 Remaining: <b>{displayedDistance} km</b>
              </span>
              <span>
                ⏱ ETA: <b>{getDisplayedEta()}</b>
              </span>
            </div>
          )}

          {/* Traffic + Weather */}
          <div className="mt-1 flex justify-between text-xs">
            <div>
              Traffic: <span className="font-semibold">{traffic}</span>
            </div>
            <div>
              Weather:{" "}
              <span className="font-semibold">
                {weather
                  ? `${weather.desc}${
                      weather.temp !== "N/A" ? " - " + weather.temp + "°C" : ""
                    }`
                  : "N/A"}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Speed */}
        <div className="col-span-3 bg-gray-900 rounded p-4 flex flex-col items-center">
          <CircularProgressbar
            value={speed}
            maxValue={220}
            text={`${speed} km/h`}
            styles={buildStyles({
              textColor: "#fff",
              pathColor: speed > 150 ? "red" : speed > 100 ? "orange" : "green",
            })}
          />
        </div>

        {/* Controls */}
        <div className="col-span-12 flex justify-center mt-6 space-x-4">
          <button onClick={startSystem} className="px-4 py-2 bg-green-600 rounded">
            Start
          </button>
          <button onClick={stopSystem} className="px-4 py-2 bg-red-600 rounded">
            Stop
          </button>
          <button onClick={accelerate} className="px-4 py-2 bg-blue-600 rounded">
            Accelerator (+5)
          </button>
          <button onClick={brake} className="px-4 py-2 bg-yellow-500 rounded">
            Brake (-10)
          </button>
          <button
            onClick={() => setSpeed((s) => Math.max(0, s - 50))}
            className="px-4 py-2 bg-indigo-600 rounded"
          >
            Hard Brake (-50)
          </button>
        </div>

        {/* Alerts log */}
        <div className="col-span-12 mt-4 bg-gray-900 rounded p-3">
          <h3 className="font-semibold mb-2">Recent Alerts</h3>
          <div className="space-y-1 max-h-36 overflow-y-auto">
            {alertsLog.length === 0 && (
              <div className="text-sm text-gray-400">No alerts yet</div>
            )}
            {alertsLog.map((a, i) => (
              <div key={i} className="text-sm">
                {a.time} — {a.msg}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

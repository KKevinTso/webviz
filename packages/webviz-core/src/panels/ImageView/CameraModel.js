// @flow
//
//  Copyright (c) 2018-present, Cruise LLC
//
//  This source code is licensed under the Apache License, Version 2.0,
//  found in the LICENSE file in the root directory of this source tree.
//  You may not use this file except in compliance with the License.

import type { Point, CameraInfo } from "webviz-core/src/types/Messages";

const DISTORTION_STATE = {
  NONE: "NONE",
  CALIBRATED: "CALIBRATED",
};

type DistortionState = $Values<typeof DISTORTION_STATE>;

const PINHOLE_MODELS = ["plumb_bob", "rational_polynomial"];
const FISHEYE_MODELS = ["kannala_brandt", "equidistant"];

function identity3(): number[] {
  return [1, 0, 0, 0, 1, 0, 0, 0, 1];
}

function filledP(K: $ReadOnlyArray<number>, P: $ReadOnlyArray<number>): number[] {
  if (P && P.length >= 12 && (P[0] !== 0 || P[5] !== 0)) {
    return Array.from(P);
  }
  return [K[0] || 0, 0, K[2] || 0, 0, 0, K[4] || 0, K[5] || 0, 0, 0, 0, 1, 0];
}

// Pinhole math follows ROS image_geometry. Fisheye uses the public Kannala-Brandt
// / OpenCV fisheye projection. fisheye62 uses the public Project Aria model with
// the coefficient list documented for Foxglove CameraCalibration.
export default class PinholeCameraModel {
  _distortionState: DistortionState = DISTORTION_STATE.NONE;
  _model: string = "";
  D: $ReadOnlyArray<number> = [];
  K: $ReadOnlyArray<number> = [];
  P: $ReadOnlyArray<number> = [];
  R: $ReadOnlyArray<number> = [];

  constructor(info: CameraInfo) {
    const { binning_x, binning_y, roi, distortion_model, D, K, P, R } = info;

    this.K = K || [];
    this.D = D || [];
    this.R = R && R.length === 9 ? R : identity3();
    this.P = filledP(this.K, P || []);
    this._model = distortion_model || "";

    if (!this.K.length || Number(this.K[0]) === 0) {
      this._distortionState = DISTORTION_STATE.NONE;
      return;
    }

    if (distortion_model === "") {
      this._distortionState = DISTORTION_STATE.NONE;
      return;
    }

    const binningX = binning_x ? binning_x : 1;
    const binningY = binning_y ? binning_y : 1;
    const roiInfo = roi || { x_offset: 0, y_offset: 0 };
    const adjustBinning = binningX > 1 || binningY > 1;
    const adjustRoi = roiInfo.x_offset !== 0 || roiInfo.y_offset !== 0;

    if (adjustBinning || adjustRoi) {
      throw new Error(
        "Failed to initialize camera model: unable to handle adjusted binning and adjusted roi camera models."
      );
    }

    if (this.P[3] !== 0 || this.P[7] !== 0) {
      throw new Error(
        "Failed to initialize camera model: projection matrix implies non monocular camera - cannot handle at this time."
      );
    }

    if (PINHOLE_MODELS.includes(distortion_model)) {
      this._distortionState = !this.D.length || this.D[0] === 0.0 ? DISTORTION_STATE.NONE : DISTORTION_STATE.CALIBRATED;
    } else if (FISHEYE_MODELS.includes(distortion_model) || distortion_model === "fisheye62") {
      this._distortionState = DISTORTION_STATE.CALIBRATED;
    } else {
      throw new Error(
        `Failed to initialize camera model: distortion_model ${distortion_model} is unknown. Supported models: plumb_bob, rational_polynomial, kannala_brandt, equidistant, fisheye62.`
      );
    }
  }

  isCalibrated(): boolean {
    return this._distortionState === DISTORTION_STATE.CALIBRATED;
  }

  unrectifyPoint({ x: rectX, y: rectY }: Point): { x: number, y: number } {
    if (this._distortionState === DISTORTION_STATE.NONE) {
      return { x: rectX, y: rectY };
    }
    if (FISHEYE_MODELS.includes(this._model)) {
      return this._unrectifyFisheye(rectX, rectY);
    }
    if (this._model === "fisheye62") {
      return this._unrectifyFisheye62(rectX, rectY);
    }
    return this._unrectifyPinhole(rectX, rectY);
  }

  _normalizedFromRectified(rectX: number, rectY: number): { xp: number, yp: number } {
    const { P, R } = this;
    const fx = P[0] || this.K[0];
    const fy = P[5] || this.K[4];
    const cx = P[2] || this.K[2];
    const cy = P[6] || this.K[5];
    const tx = P[3] || 0;
    const ty = P[7] || 0;
    const x1 = (rectX - cx - tx) / fx;
    const y1 = (rectY - cy - ty) / fy;
    const X = R[0] * x1 + R[1] * y1 + R[2];
    const Y = R[3] * x1 + R[4] * y1 + R[5];
    const W = R[6] * x1 + R[7] * y1 + R[8];
    return { xp: X / W, yp: Y / W };
  }

  _unrectifyPinhole(rectX: number, rectY: number): { x: number, y: number } {
    const { D, K } = this;
    const { xp, yp } = this._normalizedFromRectified(rectX, rectY);
    const r2 = xp * xp + yp * yp;
    const r4 = r2 * r2;
    const r6 = r4 * r2;
    const a1 = 2 * xp * yp;
    const k1 = D[0] || 0;
    const k2 = D[1] || 0;
    const p1 = D[2] || 0;
    const p2 = D[3] || 0;
    const k3 = D[4] || 0;
    let barrel_correction = 1 + k1 * r2 + k2 * r4 + k3 * r6;
    if (D.length >= 8) {
      barrel_correction /= 1.0 + (D[5] || 0) * r2 + (D[6] || 0) * r4 + (D[7] || 0) * r6;
    }
    const xpp = xp * barrel_correction + p1 * a1 + p2 * (r2 + 2 * (xp * xp));
    const ypp = yp * barrel_correction + p1 * (r2 + 2 * (yp * yp)) + p2 * a1;
    return { x: xpp * K[0] + K[2], y: ypp * K[4] + K[5] };
  }

  _unrectifyFisheye(rectX: number, rectY: number): { x: number, y: number } {
    const { D, K } = this;
    const { xp, yp } = this._normalizedFromRectified(rectX, rectY);
    const r = Math.sqrt(xp * xp + yp * yp);
    const theta = Math.atan(r);
    const t2 = theta * theta;
    const t4 = t2 * t2;
    const t6 = t4 * t2;
    const t8 = t4 * t4;
    const k1 = D[0] || 0;
    const k2 = D[1] || 0;
    const k3 = D[2] || 0;
    const k4 = D[3] || 0;
    const thetaD = theta * (1 + k1 * t2 + k2 * t4 + k3 * t6 + k4 * t8);
    const scale = r > 1e-8 ? thetaD / r : 1;
    return { x: xp * scale * K[0] + K[2], y: yp * scale * K[4] + K[5] };
  }

  _unrectifyFisheye62(rectX: number, rectY: number): { x: number, y: number } {
    const { D, K } = this;
    const { xp, yp } = this._normalizedFromRectified(rectX, rectY);
    const r = Math.sqrt(xp * xp + yp * yp);
    let theta = Math.atan(r);
    const critTheta = D[6];
    if (critTheta && theta > critTheta) {
      theta = critTheta;
    }
    const t2 = theta * theta;
    // Foxglove lists fisheye62 as k0, k1, k2, k3, p0, p1, optional crit_theta.
    const radial =
      theta *
      (1 + (D[0] || 0) * t2 + (D[1] || 0) * t2 * t2 + (D[2] || 0) * t2 * t2 * t2 + (D[3] || 0) * t2 * t2 * t2 * t2);
    const scale = r > 1e-8 ? radial / r : 1;
    const ur = xp * scale;
    const vr = yp * scale;
    const rd2 = ur * ur + vr * vr;
    const p0 = D[4] || 0;
    const p1 = D[5] || 0;
    const tx = p0 * (2 * ur * ur + rd2) + 2 * p1 * ur * vr;
    const ty = p1 * (2 * vr * vr + rd2) + 2 * p0 * ur * vr;
    return { x: (ur + tx) * K[0] + K[2], y: (vr + ty) * K[4] + K[5] };
  }
}

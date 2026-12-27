"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Stepchain = void 0;
/**
 * Base class for a step-chain state machine (Schrittkette).
 * Port of logamatic/protocol/stepchain.py
 */
class Stepchain {
    constructor() {
        this.step = 255; // 255 = init; guarantees newstep=true on first run
        this.laststep = 0;
        this.nextstep = 0;
        this.newstep = true;
        this.starttime = Date.now() / 1000;
        this.stepdauer = 0;
    }
    schritt() {
        // Override in subclass
    }
    running() {
        this.newstep = this.step !== this.nextstep;
        if (this.newstep) {
            this.starttime = Date.now() / 1000;
            this.laststep = this.step;
        }
        this.stepdauer = Date.now() / 1000 - this.starttime;
        this.step = this.nextstep;
        this.schritt();
    }
    setnewstep(step) {
        this.nextstep = step;
    }
    triggerDauer() {
        this.starttime = Date.now() / 1000;
    }
}
exports.Stepchain = Stepchain;

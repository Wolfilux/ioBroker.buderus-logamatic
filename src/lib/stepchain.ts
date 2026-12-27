/**
 * Base class for a step-chain state machine (Schrittkette).
 * Port of logamatic/protocol/stepchain.py
 */
export class Stepchain {
    step = 255; // 255 = init; guarantees newstep=true on first run
    laststep = 0;
    nextstep = 0;
    newstep = true;
    starttime = Date.now() / 1000;
    stepdauer = 0;

    schritt(): void {
        // Override in subclass
    }

    running(): void {
        this.newstep = this.step !== this.nextstep;
        if (this.newstep) {
            this.starttime = Date.now() / 1000;
            this.laststep = this.step;
        }
        this.stepdauer = Date.now() / 1000 - this.starttime;
        this.step = this.nextstep;
        this.schritt();
    }

    setnewstep(step: number): void {
        this.nextstep = step;
    }

    triggerDauer(): void {
        this.starttime = Date.now() / 1000;
    }
}

import { SurfaceInput, type SurfaceEvent, type SurfaceSource } from './core-input.js';

function emptyTiming() {
    return { noteOns: 0, noteOffs: 0, completedBursts: 0, cancelledBursts: 0,
        incompleteFlushes: 0, pending: false, peakWaitMs: null as number | null, peakDrainMs: null as number | null };
}
export type LaunchpadTiming = ReturnType<typeof emptyTiming>;

/** A burst starts with the first accepted native Launchpad edge. It ends when
 * the shared queue drains, including any retries and other controllers.
 * No per-note log, extra transport calls or clock reads outside a live check. */
class MeasuredInput extends SurfaceInput {
    private pendingInput = false;
    private timing?: LaunchpadTiming;
    private queuedAt = 0;
    private attemptedAt?: number;

    hasPending(): boolean { return this.pendingInput; }
    startTiming(): void { this.timing = emptyTiming(); }
    stopTiming(): LaunchpadTiming | undefined {
        const result = this.timing;
        this.timing = undefined;
        return result;
    }

    override enqueue(source: SurfaceSource, event: SurfaceEvent): boolean {
        if (!super.enqueue(source, event)) return false;
        this.pendingInput = true;
        const timing = this.timing;
        if (timing && source === 0 && event.status !== 160) {
            if (event.status === 144 && event.value > 0) timing.noteOns++;
            else timing.noteOffs++;
            if (!timing.pending) {
                timing.pending = true;
                this.queuedAt = Date.now();
                this.attemptedAt = undefined;
            }
        }
        return true;
    }

    override release(source: SurfaceSource): void {
        super.release(source);
        this.pendingInput = true; // The release fence must also reach the engine.
        if (source === 0 && this.timing?.pending) {
            this.timing.cancelledBursts++;
            this.timing.pending = false;
        }
    }

    override flush(): boolean {
        const timing = this.timing;
        if (timing?.pending && this.attemptedAt === undefined) this.attemptedAt = Date.now();
        const drained = super.flush();
        this.pendingInput = !drained;
        if (timing?.pending && this.attemptedAt !== undefined) {
            if (!drained) {
                timing.incompleteFlushes++;
            } else {
                const finishedAt = Date.now();
                if (this.attemptedAt < this.queuedAt || finishedAt < this.attemptedAt) {
                    timing.cancelledBursts++;
                } else {
                    timing.completedBursts++;
                    timing.peakWaitMs = Math.max(timing.peakWaitMs ?? 0, this.attemptedAt - this.queuedAt);
                    timing.peakDrainMs = Math.max(timing.peakDrainMs ?? 0, finishedAt - this.queuedAt);
                }
                timing.pending = false;
            }
        }
        return drained;
    }
}

/** The sole surface command transport for this processor instance. */
export const surfaceInput = new MeasuredInput((key,value,timeout) =>
    typeof host_module_set_param_blocking !== 'function' || host_module_set_param_blocking(key,value,timeout), Date.now()*128);
declare function host_module_set_param_blocking(key: string, value: string, timeout: number): boolean;

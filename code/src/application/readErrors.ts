/** Errors of the read services. Its own module, so that the report and limit services do not import each other. */

/**
 * A report read that kept seeing writes land under it (several reads in a row). Not a defect: the screen shows its
 * Error state with Retry. The message holds no user value (doc 20 §3).
 */
export class ReportReadUnstableError extends Error {
  readonly code = 'report_read_unstable';

  constructor() {
    super('report_read_unstable');
    this.name = 'ReportReadUnstableError';
  }
}

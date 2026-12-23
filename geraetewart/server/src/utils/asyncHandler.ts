import type { Request, Response, NextFunction, RequestHandler } from 'express';

/**
 * Express 4 kennt keine Promises: Wirft ein `async`-Handler ausserhalb seines
 * eigenen try/catch, entsteht eine unbehandelte Ablehnung – und Node beendet
 * daraufhin den ganzen Prozess. Ein einziger kaputter Request legte so das
 * Add-on lahm.
 *
 * Dieser Umschlag reicht jeden Fehler an die Fehlerbehandlung von Express
 * weiter (`next(err)`), synchron wie asynchron. Die Handler behalten ihre
 * eigenen try/catch-Blöcke für verständliche Meldungen; das hier ist das Netz
 * darunter.
 */
export function asyncHandler<Req extends Request = Request>(
  handler: (req: Req, res: Response, next: NextFunction) => unknown,
): RequestHandler {
  return (req, res, next) => {
    try {
      Promise.resolve(handler(req as Req, res, next)).catch(next);
    } catch (err) {
      next(err);
    }
  };
}

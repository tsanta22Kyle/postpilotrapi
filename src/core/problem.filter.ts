import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { STATUS_CODES } from 'node:http';

/** Map exceptions to problem details without exposing internal server errors. */
export function toProblem(error: unknown) {
  const status =
    error instanceof HttpException
      ? error.getStatus()
      : HttpStatus.INTERNAL_SERVER_ERROR;
  const response =
    error instanceof HttpException ? error.getResponse() : undefined;
  const message =
    typeof response === 'string'
      ? response
      : response && typeof response === 'object' && 'message' in response
        ? response.message
        : undefined;
  const detail =
    status < 500
      ? Array.isArray(message)
        ? message.join('; ')
        : typeof message === 'string'
          ? message
          : STATUS_CODES[status]
      : 'An unexpected error occurred';
  return {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    detail,
  };
}

/** Return consistent HTTP problem responses for uncaught exceptions. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  constructor(private readonly adapterHost: HttpAdapterHost) {}
  /** Serialize an exception through the configured HTTP adapter. */
  catch(error: unknown, host: ArgumentsHost) {
    const { httpAdapter } = this.adapterHost;
    const response = host.switchToHttp().getResponse();
    const problem = toProblem(error);
    httpAdapter.setHeader(response, 'Content-Type', 'application/problem+json');
    httpAdapter.reply(response, problem, problem.status);
  }
}

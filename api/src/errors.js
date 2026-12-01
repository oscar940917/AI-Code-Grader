// errors.js

// codes enum
export const ErrorsCodes = Object.freeze({
  App: {
    
    /**
     * @enum {string}
     */
    Grade: {
      BadRequest: 'GRADE_400',
    },
  },
  /**
   * @enum {string}
   */
  Auth: {
    TokenExpired: 'AUTH_001',
    InvalidToken: 'AUTH_002',
  },
  /**
   * @enum {string}
   */
  User: {
    UserNotFound: 'USER_001',
    IllegalUsername: 'USER_002',
    UsernameExists: 'USER_011',
    PasswordIncorrect: 'USER_012',
    LoginIncorrect: 'USER_013',
    EmailExists: 'USER_014',
    },
});

/**
 * User Errors
 * @class
 * @extends Error
 */
export class UserError extends Error {
  /**
   * new an Error
   * @param {ErrorsCodes.User} code     - Error Code
   * @param {string} message            - message
   * @param {number} [statusCode = 400] - status
   */
  constructor(code, message, statusCode = 400) {
    super(message);
    this.name = 'UserError';
    this.code = code;
    this.statusCode = statusCode;
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, this.constructor);
    }
  }
};


export const Errors = {
  ErrorsCodes,
  UserError,
};

export default Errors;
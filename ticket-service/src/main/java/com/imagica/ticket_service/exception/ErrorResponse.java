package com.imagica.ticket_service.exception;

public class ErrorResponse {

    private final boolean success;
    private final String errorCode;
    private final String message;

    public ErrorResponse(boolean success, String errorCode, String message) {
        this.success = success;
        this.errorCode = errorCode;
        this.message = message;
    }

    public boolean isSuccess() {
        return success;
    }

    public String getErrorCode() {
        return errorCode;
    }

    public String getMessage() {
        return message;
    }
}

package com.romeflix.tv.core

/**
 * A tiny outcome type for operations that either succeed with a value or fail
 * with a user-facing (Spanish) message. Named [RfResult] to avoid clashing with
 * kotlin.Result while staying ergonomic in when-expressions.
 */
sealed interface RfResult<out T> {
    data class Success<T>(val data: T) : RfResult<T>
    data class Error(val message: String, val cause: Throwable? = null) : RfResult<Nothing>

    val isSuccess: Boolean get() = this is Success

    fun getOrNull(): T? = (this as? Success)?.data

    inline fun <R> map(transform: (T) -> R): RfResult<R> = when (this) {
        is Success -> Success(transform(data))
        is Error -> this
    }

    inline fun onSuccess(action: (T) -> Unit): RfResult<T> {
        if (this is Success) action(data)
        return this
    }

    inline fun onError(action: (Error) -> Unit): RfResult<T> {
        if (this is Error) action(this)
        return this
    }

    companion object {
        fun <T> success(data: T): RfResult<T> = Success(data)
        fun error(message: String, cause: Throwable? = null): RfResult<Nothing> = Error(message, cause)
    }
}

/**
 * Screen-level load state for Compose, distinct from [RfResult]: it adds a
 * [Loading] case (and an idle-empty start) so a UI can render spinner / content /
 * error without a nullable soup.
 */
sealed interface Loadable<out T> {
    data object Loading : Loadable<Nothing>
    data class Ready<T>(val data: T) : Loadable<T>
    data class Failed(val message: String, val cause: Throwable? = null) : Loadable<Nothing>

    companion object {
        /** Fold an [RfResult] into a [Loadable] terminal state. */
        fun <T> from(result: RfResult<T>): Loadable<T> = when (result) {
            is RfResult.Success -> Ready(result.data)
            is RfResult.Error -> Failed(result.message, result.cause)
        }
    }
}

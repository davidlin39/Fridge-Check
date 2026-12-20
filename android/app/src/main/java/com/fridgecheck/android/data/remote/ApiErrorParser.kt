package com.fridgecheck.android.data.remote

import com.fridgecheck.android.data.remote.dto.ErrorDetailDto
import com.google.gson.Gson
import retrofit2.HttpException
import java.io.IOException
import java.net.SocketTimeoutException

object ApiErrorParser {
    private val gson = Gson()

    fun parse(throwable: Throwable, fallback: String = "Something went wrong — please try again."): String {
        return when (throwable) {
            is HttpException -> {
                val raw = runCatching { throwable.response()?.errorBody()?.string() }.getOrNull()
                val dto = raw?.let { runCatching { gson.fromJson(it, ErrorDetailDto::class.java) }.getOrNull() }
                dto?.detail
                    ?: dto?.errorDescription
                    ?: dto?.msg
                    ?: dto?.message
                    ?: "Request failed (${throwable.code()})"
            }
            is SocketTimeoutException -> "The request timed out. Please try again."
            is IOException -> "Could not reach the server. Check your internet connection or offline cache."
            else -> throwable.message?.takeIf { it.isNotBlank() } ?: fallback
        }
    }
}

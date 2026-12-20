package com.fridgecheck.android.ui.viewmodel

import androidx.lifecycle.ViewModel
import io.reactivex.rxjava3.disposables.CompositeDisposable
import io.reactivex.rxjava3.disposables.Disposable

abstract class BaseRxViewModel : ViewModel() {
    protected val disposables = CompositeDisposable()

    protected fun Disposable.track(): Disposable {
        disposables.add(this)
        return this
    }

    override fun onCleared() {
        disposables.clear()
        super.onCleared()
    }
}
